import * as XLSX from 'xlsx';
import {
  AuditLogEntry,
  BoqItem,
  ClientReceipt,
  DirectExpense,
  EquipmentRental,
  LaborSplit,
  Language,
  MaterialRecipeItem,
  PartnerEntityType,
  PartnerProfile,
  PartnerRole,
  PaymentInstallment,
  ProcurementRequest,
  PettyCashCustody,
  PettyCashExpense,
  ProgressMeasurement,
  ProjectInfo,
  ProjectMode,
  ProjectState,
  ReportFilter,
  ScopeType,
  SubcontractorPayment,
  SupplyDelivery,
  VariationOrder,
  VatRemittance,
} from '../types';
import {
  computeAllBoqMetrics,
  computeMaterialVariances,
  computePettyCashSummary,
  computeSupplyMetrics,
  getExpenseAmounts,
  getMeasurementPayable,
  getEffectiveLaborUnitRate,
  getSubcontractorRateForItem,
  round2,
  inclUnitPrice,
} from './calculations';
import { localizeCategory } from './categories';
import { todayLocal } from './date';
import { buildDynamicReportTitle, matchesDateFilter } from './reportUtils';
export { buildDynamicReportTitle, matchesDateFilter };

function autoFitColumns(rows: Array<Record<string, unknown>>, extraMin = 12): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    const maxLen = rows.reduce((max, row) => {
      const val = row[key];
      const len = val !== null && val !== undefined ? String(val).length : 0;
      return Math.max(max, len);
    }, key.length);
    return { wch: Math.min(48, Math.max(extraMin, maxLen + 4)) };
  });
}

function sheetFromRows(rows: Record<string, unknown>[], rtl = false): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = autoFitColumns(rows);
  if (rtl) {
    ws['!views'] = [{ rightToLeft: true }];
  }
  return ws;
}

function executiveReportSheet(
  title: string,
  subtitle: string,
  rows: Record<string, unknown>[],
  lang: Language
): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([[title], [subtitle], []]);
  if (rows.length > 0) {
    XLSX.utils.sheet_add_json(ws, rows, { origin: 'A4' });
    const colCount = Object.keys(rows[0]).length;
    if (colCount > 1) {
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } },
      ];
    }
    ws['!cols'] = autoFitColumns(rows, 14);
  } else {
    XLSX.utils.sheet_add_aoa(
      ws,
      [[lang === 'ar' ? 'لا توجد بيانات مطابقة' : 'No matching records']],
      { origin: 'A4' }
    );
  }
  if (lang === 'ar') {
    ws['!views'] = [{ rightToLeft: true }];
  }
  return ws;
}

export function exportFullProjectWorkbook(
  state: ProjectState,
  auditLogs: AuditLogEntry[] = []
): void {
  const wb = XLSX.utils.book_new();
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const boqMetrics = computeAllBoqMetrics(state);
  const supplyMetrics = computeSupplyMetrics(state);
  const pettySummary = computePettyCashSummary(state);
  const variances = computeMaterialVariances(state);

  const totalSellExcl = round2(boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0));
  const totalSellIncl = round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
  const totalCostExcl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
  const totalCostIncl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0));
  const totalProfitExcl = round2(totalSellExcl - totalCostExcl);

  // Sheet 1: 1_Project_Info
  const sheet1Rows = [
    { Field: 'quotationRef', Label: 'Quotation Reference', Value: state.projectInfo.quotationRef },
    { Field: 'projectNameAr', Label: 'Project Name (AR)', Value: state.projectInfo.projectNameAr },
    { Field: 'projectNameEn', Label: 'Project Name (EN)', Value: state.projectInfo.projectNameEn },
    { Field: 'clientName', Label: 'Client Name', Value: state.projectInfo.clientName },
    { Field: 'location', Label: 'Location', Value: state.projectInfo.location },
    { Field: 'projectMode', Label: 'Project Mode', Value: state.projectInfo.projectMode },
    { Field: 'currency', Label: 'Currency', Value: state.projectInfo.currency },
    { Field: 'vatRate', Label: 'VAT Rate', Value: vatRate },
    { Field: 'siteSupervisor', Label: 'Site Supervisor', Value: state.projectInfo.siteSupervisor },
    { Field: 'startDate', Label: 'Start Date', Value: state.projectInfo.startDate },
    { Field: 'projectStatus', Label: 'Project Status', Value: state.projectInfo.projectStatus ?? 'active' },
    { Field: 'budgetPolicyJson', Label: 'Budget Policy', Value: state.projectInfo.budgetPolicy ? JSON.stringify(state.projectInfo.budgetPolicy) : '' },
    { Field: 'contractTermsJson', Label: 'Contract Terms', Value: state.projectInfo.contractTerms ? JSON.stringify(state.projectInfo.contractTerms) : '' },
    { Field: 'vatRemittancesJson', Label: 'VAT Remittances', Value: (state.vatRemittances ?? []).length > 0 ? JSON.stringify(state.vatRemittances) : '' },
    { Field: 'variationOrdersJson', Label: 'Variation Orders', Value: (state.variationOrders ?? []).length > 0 ? JSON.stringify(state.variationOrders) : '' },
    { Field: 'summary_totalSellExclVat', Label: 'Total Contract Value (Excl. VAT)', Value: totalSellExcl },
    { Field: 'summary_totalSellInclVat', Label: 'Total Contract Value (Incl. 15% VAT)', Value: totalSellIncl },
    { Field: 'summary_totalCostExclVat', Label: 'Total Estimated Direct Cost (Excl. VAT)', Value: totalCostExcl },
    { Field: 'summary_totalCostInclVat', Label: 'Total Estimated Direct Cost (Incl. 15% VAT)', Value: totalCostIncl },
    { Field: 'summary_expectedProfitExclVat', Label: 'Planned gross profit (Excl. VAT)', Value: totalProfitExcl },
    { Field: 'summary_maxPhasePettyCashInclVat', Label: 'Max Allowed Phase Petty Cash (Incl. 15% VAT)', Value: pettySummary.maxPhaseInclVat },
  ];
  XLSX.utils.book_append_sheet(wb, sheetFromRows(sheet1Rows), '1_Project_Info');

  // Sheet 2: 2_BOQ_Master
  const sheet2Rows = boqMetrics.map((m) => ({
    id: m.boqItem.id,
    itemCode: m.boqItem.itemCode,
    descriptionAr: m.boqItem.descriptionAr,
    descriptionEn: m.boqItem.descriptionEn,
    scopeType: m.boqItem.scopeType,
    unit: m.boqItem.unit,
    contractQty: m.boqItem.contractQty,
    executedQty: m.cumulativeExecutedQty,
    sellRateExclVat: m.boqItem.sellRateExclVat,
    laborSubcontractorName: m.boqItem.laborSubcontractorName,
    laborUnitRate: getEffectiveLaborUnitRate(m.boqItem),
    laborRateMode: m.boqItem.laborRateMode ?? 'agreed',
    laborSplitsJson:
      m.boqItem.laborSplits && m.boqItem.laborSplits.length > 0
        ? JSON.stringify(m.boqItem.laborSplits)
        : '',
    primarySupplierName: m.boqItem.primarySupplierName,
    pettyCashUnitAllowance: m.boqItem.pettyCashUnitAllowance,
    materialUnitCostExclVat: m.materialUnitCost,
    totalDirectUnitCostExclVat: m.totalDirectUnitCost,
    costRatioPct: m.costRatioPct,
    riskLevel: m.riskLevel,
    totalSellExclVat: m.totalSellExclVat,
    totalSellInclVat: m.totalSellInclVat,
    expectedProfitExclVat: m.expectedProfitExclVat,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet2Rows.length > 0
        ? sheet2Rows
        : [{ id: '', itemCode: '', descriptionAr: '', descriptionEn: '' }]
    ),
    '2_BOQ_Master'
  );

  // Sheet 3: 3_BOQ_Materials_Recipe
  const sheet3Rows = state.materialRecipes.map((mat) => {
    const boq = state.boqItems.find((b) => b.id === mat.boqItemId);
    return {
      id: mat.id,
      boqItemId: mat.boqItemId,
      itemCode: boq?.itemCode ?? '',
      materialName: mat.materialName,
      unit: mat.unit,
      qtyPerBoqUnit: mat.qtyPerBoqUnit,
      approvedUnitPriceExclVat: mat.approvedUnitPriceExclVat,
      assignedSupplierName: mat.assignedSupplierName ?? boq?.primarySupplierName ?? '',
      lineCostPerBoqUnit: round2(mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat),
      totalRequiredContractQty: round2((boq?.contractQty ?? 0) * mat.qtyPerBoqUnit),
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet3Rows.length > 0
        ? sheet3Rows
        : [{ id: '', boqItemId: '', itemCode: '', materialName: '' }]
    ),
    '3_BOQ_Materials_Recipe'
  );

  // Sheet 4: 4_Supply_Deliveries
  const sheet4Rows = supplyMetrics.map((sm) => ({
    id: sm.delivery.id,
    date: sm.delivery.date,
    boqItemId: sm.delivery.boqItemId,
    itemCode: sm.boqItem?.itemCode ?? '',
    materialId: sm.delivery.materialId,
    materialName: sm.material?.materialName ?? '',
    deliveredQty: sm.delivery.deliveredQty,
    actualUnitPriceExclVat: sm.delivery.actualUnitPriceExclVat,
    totalExclVat: sm.totalExclVat,
    vat15Amount: sm.vatAmount,
    totalInclVat: sm.totalInclVat,
    supplierName: sm.delivery.supplierName,
    isAlternativeSupplier: sm.delivery.isAlternativeSupplier ? 'TRUE' : 'FALSE',
    paymentMethod: sm.delivery.paymentMethod,
    paymentStatus: sm.paymentStatus,
    paidAmountInclVat: sm.paidAmountInclVat,
    remainingBalanceInclVat: sm.remainingBalanceInclVat,
    paymentDatesSummary: sm.delivery.payments
      .map((p) => `${p.date}: ${p.amountInclVat} (${p.note})`)
      .join(' | '),
    paymentsJson: JSON.stringify(sm.delivery.payments),
    notes: sm.delivery.notes,
    orderId: sm.delivery.orderId ?? '',
    orderLineId: sm.delivery.orderLineId ?? '',
    rejectedQty: sm.delivery.rejectedQty ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet4Rows.length > 0
        ? sheet4Rows
        : [{ id: '', date: '', boqItemId: '', materialId: '' }]
    ),
    '4_Supply_Deliveries'
  );

  // Sheet 5: 5_Progress_Measurements
  const sheet5Rows = state.progressMeasurements.map((pm) => {
    const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
    const rate = boq ? getSubcontractorRateForItem(boq, pm.subcontractorName) : 0;
    const payableExcl = round2(pm.newlyExecutedQty * rate);
    const vat = round2(getMeasurementPayable(state, pm).incl - payableExcl);
    return {
      id: pm.id,
      date: pm.date,
      boqItemId: pm.boqItemId,
      itemCode: boq?.itemCode ?? '',
      phaseName: pm.phaseName,
      subcontractorName: pm.subcontractorName,
      newlyExecutedQty: pm.newlyExecutedQty,
      laborUnitRate: rate,
      payableExclVat: payableExcl,
      vat15Amount: vat,
      payableInclVat: round2(payableExcl + vat),
      notes: pm.notes,
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet5Rows.length > 0
        ? sheet5Rows
        : [{ id: '', date: '', boqItemId: '', newlyExecutedQty: 0 }]
    ),
    '5_Progress_Measurements'
  );

  // Sheet 6: 6_Petty_Cash_Custody
  const sheet6Rows = [
    ...state.pettyCashCustodies.map((c) => ({
      recordType: 'CUSTODY',
      id: c.id,
      custodyId: c.id,
      custodyRef: c.custodyRef,
      date: c.date,
      supervisorName: c.supervisorName,
      description: c.notes,
      category: 'Custody Advance',
      receiptRef: c.custodyRef,
      amountExclVat: round2(c.issuedAmountInclVat / (1 + vatRate)),
      vat15Amount: round2(c.issuedAmountInclVat - c.issuedAmountInclVat / (1 + vatRate)),
      amountInclVat: c.issuedAmountInclVat,
      status: c.status,
      settledAmountInclVat: c.settledAmountInclVat,
      carriedForwardAmountInclVat: c.carriedForwardAmountInclVat,
      settlementDate: c.settlementDate ?? '',
      notes: c.notes,
    })),
    ...state.pettyCashExpenses.map((e) => {
      const cust = state.pettyCashCustodies.find((c) => c.id === e.custodyId);
      const amounts = getExpenseAmounts(e, vatRate);
      const vat = amounts.vat;
      return {
        recordType: 'EXPENSE',
        id: e.id,
        custodyId: e.custodyId,
        custodyRef: cust?.custodyRef ?? '',
        date: e.date,
        supervisorName: cust?.supervisorName ?? state.projectInfo.siteSupervisor,
        description: e.description,
        category: e.category,
        receiptRef: e.receiptRef,
        amountExclVat: e.amountExclVat,
        vat15Amount: vat,
        amountInclVat: amounts.incl,
        vatMode: e.vatMode ?? 'excl',
        status: 'Expense',
        settledAmountInclVat: 0,
        carriedForwardAmountInclVat: 0,
        settlementDate: '',
        notes: e.notes,
      };
    }),
    ...(state.directExpenses ?? []).map((e) => {
      const amounts = getExpenseAmounts(e, vatRate);
      return {
        recordType: 'DIRECT_EXPENSE',
        id: e.id,
        custodyId: '',
        custodyRef: e.serialNo ?? '',
        date: e.date,
        supervisorName: e.payee ?? '',
        description: e.description,
        category: e.category,
        receiptRef: e.receiptRef,
        amountExclVat: e.amountExclVat,
        vat15Amount: amounts.vat,
        amountInclVat: amounts.incl,
        vatMode: e.vatMode ?? 'none',
        status: 'Direct Expense',
        settledAmountInclVat: 0,
        carriedForwardAmountInclVat: 0,
        settlementDate: '',
        notes: e.notes,
      };
    }),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet6Rows.length > 0
        ? sheet6Rows
        : [{ recordType: 'CUSTODY', id: '', custodyRef: '', date: '' }]
    ),
    '6_Petty_Cash_Custody'
  );

  // Sheet 7: 7_Profitability_Risk
  const sheet7Rows = boqMetrics.map((m) => {
    const itemAlerts = variances.filter((v) => v.boqItemId === m.boqItem.id);
    const hasOverConsumption = itemAlerts.some((a) => a.isOverConsumed);
    const actualSuppliedExcl = round2(
      supplyMetrics
        .filter((s) => s.delivery.boqItemId === m.boqItem.id)
        .reduce((sum, s) => sum + s.totalExclVat, 0)
    );
    return {
      itemCode: m.boqItem.itemCode,
      descriptionEn: m.boqItem.descriptionEn,
      descriptionAr: m.boqItem.descriptionAr,
      scopeType: m.boqItem.scopeType,
      contractValueExclVat: m.totalSellExclVat,
      contractValueInclVat: m.totalSellInclVat,
      materialCostExclVat: round2(m.materialUnitCost * m.boqItem.contractQty),
      laborCostExclVat: round2(getEffectiveLaborUnitRate(m.boqItem) * m.boqItem.contractQty),
      pettyCashAllowanceExclVat: round2(m.boqItem.pettyCashUnitAllowance * m.boqItem.contractQty),
      totalDirectCostExclVat: m.totalDirectCostExclVat,
      totalDirectCostInclVat: m.totalDirectCostInclVat,
      expectedProfitExclVat: m.expectedProfitExclVat,
      costRatioPct: m.costRatioPct,
      riskRating: m.riskLevel.toUpperCase(),
      workCompletionPct: m.completionPct,
      actualSuppliedSpendExclVat: actualSuppliedExcl,
      overConsumptionFlag: hasOverConsumption ? 'WARNING' : 'OK',
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet7Rows.length > 0
        ? sheet7Rows
        : [{ itemCode: '', contractValueExclVat: 0 }]
    ),
    '7_Profitability_Risk'
  );

  // Sheet 8: 8_Activity_Log
  const sheet8Rows = auditLogs.map((log) => ({
    id: log.id,
    timestamp: log.timestamp,
    category: log.category,
    entityRef: log.entityRef ?? '',
    amountFormatted: log.amountFormatted ?? '',
    summaryEn: log.summaryEn,
    summaryAr: log.summaryAr,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet8Rows.length > 0
        ? sheet8Rows
        : [{ id: '', timestamp: '', category: '', summaryEn: 'No activity recorded yet', summaryAr: 'لا يوجد نشاط مسجل بعد' }]
    ),
    '8_Activity_Log'
  );

  // Sheet 9: 9_Subcontractor_Payments
  const sheet9Rows = (state.subcontractorPayments ?? []).map((sp) => {
    const boq = sp.boqItemId ? state.boqItems.find((b) => b.id === sp.boqItemId) : undefined;
    return {
      id: sp.id,
      serialNo: sp.serialNo ?? '',
      date: sp.date,
      subcontractorName: sp.subcontractorName,
      boqItemId: sp.boqItemId ?? '',
      itemCode: boq?.itemCode ?? '',
      phaseName: sp.phaseName ?? '',
      amountInclVat: sp.amountInclVat,
      note: sp.note,
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet9Rows.length > 0
        ? sheet9Rows
        : [{ id: '', date: '', subcontractorName: '', boqItemId: '', amountInclVat: 0, note: '' }]
    ),
    '9_Subcontractor_Payments'
  );

  // Sheet 10: 10_Partners_Directory
  const sheet10Rows = (state.partners ?? []).map((p) => ({
    id: p.id,
    role: p.role,
    entityType: p.entityType,
    name: p.name,
    nationalId: p.nationalId ?? '',
    mobile: p.mobile ?? '',
    crNumber: p.crNumber ?? '',
    contactPersonName: p.contactPersonName ?? '',
    contactPersonPhone: p.contactPersonPhone ?? '',
    vatRegistered: p.vatRegistered === undefined ? '' : p.vatRegistered ? 'yes' : 'no',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet10Rows.length > 0
        ? sheet10Rows
        : [
            {
              id: '',
              role: '',
              entityType: '',
              name: '',
              nationalId: '',
              mobile: '',
              crNumber: '',
              contactPersonName: '',
              contactPersonPhone: '',
            },
          ]
    ),
    '10_Partners_Directory'
  );

  // Sheet 11: owner collections
  const sheet11Rows = (state.clientReceipts ?? []).map((r) => ({
    id: r.id,
    serialNo: r.serialNo ?? '',
    date: r.date,
    phaseName: r.phaseName ?? '',
    amountInclVat: r.amountInclVat,
    note: r.note,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet11Rows.length > 0
        ? sheet11Rows
        : [{ id: '', serialNo: '', date: '', phaseName: '', amountInclVat: 0, note: '' }]
    ),
    '11_Client_Receipts'
  );

  // Sheet 13: requests for quotation and supply orders (each kept whole as JSON so it round-trips)
  const sheet13Rows = (state.procurementRequests ?? []).map((r) => ({
    id: r.id,
    requestNo: r.requestNo,
    date: r.date,
    revision: r.revision,
    orderNo: r.order?.orderNo ?? '',
    orderDate: r.order?.date ?? '',
    supplierName: r.order?.supplierName ?? '',
    orderValueExclVat: r.order
      ? round2(r.order.lines.reduce((sum, l) => sum + l.qty * (l.unitPriceExclVat ?? 0), 0))
      : '',
    requestJson: JSON.stringify(r),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet13Rows.length > 0
        ? sheet13Rows
        : [{ id: '', requestNo: '', date: '', revision: 0, orderNo: '', orderDate: '', supplierName: '', orderValueExclVat: '', requestJson: '' }]
    ),
    '13_Procurement'
  );

  // Sheet 12: equipment rentals (payments kept as JSON so the sheet round-trips)
  const sheet12Rows = (state.equipmentRentals ?? []).map((r) => ({
    id: r.id,
    serialNo: r.serialNo ?? '',
    equipmentName: r.equipmentName,
    lessorName: r.lessorName,
    boqItemId: r.boqItemId ?? '',
    itemCode: r.boqItemId ? state.boqItems.find((b) => b.id === r.boqItemId)?.itemCode ?? '' : '',
    startDate: r.startDate,
    returnDate: r.returnDate ?? '',
    rateType: r.rateType,
    rateExclVat: r.rateExclVat,
    paidInclVat: round2((r.payments ?? []).reduce((s, p) => s + p.amountInclVat, 0)),
    paymentsJson: (r.payments ?? []).length > 0 ? JSON.stringify(r.payments) : '',
    notes: r.notes ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(
      sheet12Rows.length > 0
        ? sheet12Rows
        : [{ id: '', serialNo: '', equipmentName: '', lessorName: '', startDate: '', returnDate: '', rateType: '', rateExclVat: 0, paymentsJson: '', notes: '' }]
    ),
    '12_Equipment_Rentals'
  );

  const safeRef = state.projectInfo.quotationRef.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project';
  XLSX.writeFile(wb, `${safeRef}_Full_Database.xlsx`);
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function str(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val).trim();
}

function parseJsonField<T>(v: unknown): T | undefined {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export async function importFullProjectWorkbook(
  file: File
): Promise<{ state: ProjectState; importedAuditLogs: AuditLogEntry[] }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  const s1 = wb.Sheets['1_Project_Info'];
  const s2 = wb.Sheets['2_BOQ_Master'];
  const s3 = wb.Sheets['3_BOQ_Materials_Recipe'];
  const s4 = wb.Sheets['4_Supply_Deliveries'];
  const s5 = wb.Sheets['5_Progress_Measurements'];
  const s6 = wb.Sheets['6_Petty_Cash_Custody'];
  const s8 = wb.Sheets['8_Activity_Log'];
  const s9 = wb.Sheets['9_Subcontractor_Payments'];
  const s10 = wb.Sheets['10_Partners_Directory'];
  const s11 = wb.Sheets['11_Client_Receipts'];
  const s12 = wb.Sheets['12_Equipment_Rentals'];
  const s13 = wb.Sheets['13_Procurement'];

  if (!s1 || !s2) {
    throw new Error('Missing required sheets 1_Project_Info or 2_BOQ_Master');
  }

  // Parse 1_Project_Info
  const infoRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(s1);
  const infoMap = new Map<string, unknown>();
  for (const r of infoRows) {
    if (r.Field) infoMap.set(String(r.Field), r.Value);
  }

  const projectModeRaw = str(infoMap.get('projectMode'), 'Supply & Install');
  const projectMode: ProjectMode =
    projectModeRaw === 'Labor Only' ? 'Labor Only' : 'Supply & Install';

  const projectInfo: ProjectInfo = {
    quotationRef: str(infoMap.get('quotationRef'), 'QT-IMPORTED'),
    projectNameAr: str(infoMap.get('projectNameAr'), 'مشروع مستورد'),
    projectNameEn: str(infoMap.get('projectNameEn'), 'Imported Project'),
    clientName: str(infoMap.get('clientName'), ''),
    location: str(infoMap.get('location'), ''),
    projectMode,
    currency: str(infoMap.get('currency'), 'SAR'),
    vatRate: num(infoMap.get('vatRate'), 0.15),
    siteSupervisor: str(infoMap.get('siteSupervisor'), ''),
    startDate: str(infoMap.get('startDate'), todayLocal()),
    projectStatus: str(infoMap.get('projectStatus')) === 'completed' ? 'completed' : 'active',
    budgetPolicy: parseJsonField(infoMap.get('budgetPolicyJson')),
    contractTerms: parseJsonField(infoMap.get('contractTermsJson')),
  };
  const vatRemittances: VatRemittance[] = parseJsonField<VatRemittance[]>(infoMap.get('vatRemittancesJson')) ?? [];
  const variationOrders: VariationOrder[] = parseJsonField<VariationOrder[]>(infoMap.get('variationOrdersJson')) ?? [];

  // Parse 2_BOQ_Master
  const boqRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(s2);
  const boqItems: BoqItem[] = boqRows
    .filter((r) => str(r.itemCode) !== '' || str(r.id) !== '')
    .map((r, idx) => {
      const scopeRaw = str(r.scopeType, 'Supply & Install');
      const scopeType: ScopeType = scopeRaw === 'Labor Only' ? 'Labor Only' : 'Supply & Install';
      let laborSplits: LaborSplit[] | undefined;
      const splitsJson = str(r.laborSplitsJson);
      if (splitsJson) {
        try {
          const parsed = JSON.parse(splitsJson);
          if (Array.isArray(parsed) && parsed.length > 0) {
            laborSplits = parsed.map((sp, spIdx) => ({
              id: str(sp.id, `split-imp-${idx + 1}-${spIdx + 1}`),
              subcontractorName: str(sp.subcontractorName),
              allocatedQty: num(sp.allocatedQty),
              laborUnitRate: num(sp.laborUnitRate),
            }));
          }
        } catch {
          laborSplits = undefined;
        }
      }
      return {
        id: str(r.id, `boq-imp-${idx + 1}`),
        itemCode: str(r.itemCode, `ITEM-${idx + 1}`),
        descriptionAr: str(r.descriptionAr, str(r.descriptionEn)),
        descriptionEn: str(r.descriptionEn, str(r.descriptionAr)),
        scopeType,
        unit: str(r.unit, 'Unit'),
        contractQty: num(r.contractQty),
        currentPhaseQty: num(r.currentPhaseQty),
        sellRateExclVat: num(r.sellRateExclVat),
        laborSubcontractorName: str(r.laborSubcontractorName),
        laborUnitRate: num(r.laborUnitRate),
        laborRateMode: str(r.laborRateMode) === 'auto' ? 'auto' : 'agreed',
        laborSplits,
        primarySupplierName: str(r.primarySupplierName),
        pettyCashUnitAllowance: num(r.pettyCashUnitAllowance),
      };
    });

  // Parse 3_BOQ_Materials_Recipe
  const matRows = s3 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s3) : [];
  const materialRecipes: MaterialRecipeItem[] = matRows
    .filter((r) => str(r.materialName) !== '')
    .map((r, idx) => {
      let boqItemId = str(r.boqItemId);
      if (!boqItemId && str(r.itemCode)) {
        boqItemId = boqItems.find((b) => b.itemCode === str(r.itemCode))?.id ?? '';
      }
      return {
        id: str(r.id, `mat-imp-${idx + 1}`),
        boqItemId,
        materialName: str(r.materialName),
        unit: str(r.unit, 'Unit'),
        qtyPerBoqUnit: num(r.qtyPerBoqUnit),
        approvedUnitPriceExclVat: num(r.approvedUnitPriceExclVat),
        assignedSupplierName: str(r.assignedSupplierName) || undefined,
      };
    });

  // Parse 4_Supply_Deliveries
  const supRows = s4 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s4) : [];
  const supplyDeliveries: SupplyDelivery[] = supRows
    .filter((r) => str(r.boqItemId) !== '' && (num(r.deliveredQty) > 0 || num(r.rejectedQty) > 0))
    .map((r, idx) => {
      let payments: PaymentInstallment[] = [];
      const rawJson = str(r.paymentsJson);
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed)) payments = parsed;
        } catch {
          payments = [];
        }
      } else if (num(r.paidAmountInclVat) > 0) {
        payments = [
          {
            id: `pay-imp-${idx + 1}`,
            date: str(r.date, todayLocal()),
            amountInclVat: num(r.paidAmountInclVat),
            note: 'Imported payment',
          },
        ];
      }
      const pmRaw = str(r.paymentMethod, 'Single Payment');
      return {
        id: str(r.id, `sup-imp-${idx + 1}`),
        date: str(r.date, todayLocal()),
        boqItemId: str(r.boqItemId),
        materialId: str(r.materialId),
        deliveredQty: num(r.deliveredQty),
        actualUnitPriceExclVat: num(r.actualUnitPriceExclVat),
        supplierName: str(r.supplierName),
        isAlternativeSupplier: str(r.isAlternativeSupplier).toUpperCase() === 'TRUE',
        paymentMethod: pmRaw === 'Installments' ? 'Installments' : 'Single Payment',
        payments,
        notes: str(r.notes),
        orderId: str(r.orderId) || undefined,
        orderLineId: str(r.orderLineId) || undefined,
        rejectedQty: num(r.rejectedQty) > 0 ? num(r.rejectedQty) : undefined,
      };
    });

  // Parse 13_Procurement
  const procRows = s13 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s13) : [];
  const procurementRequests: ProcurementRequest[] = procRows
    .map((r) => {
      try {
        const parsed = JSON.parse(str(r.requestJson));
        return parsed && typeof parsed === 'object' && Array.isArray(parsed.lines) ? (parsed as ProcurementRequest) : null;
      } catch {
        return null;
      }
    })
    .filter((r): r is ProcurementRequest => r !== null);

  // Parse 5_Progress_Measurements
  const progRows = s5 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s5) : [];
  const progressMeasurements: ProgressMeasurement[] = progRows
    .filter((r) => str(r.boqItemId) !== '' && num(r.newlyExecutedQty) > 0)
    .map((r, idx) => ({
      id: str(r.id, `prog-imp-${idx + 1}`),
      date: str(r.date, todayLocal()),
      boqItemId: str(r.boqItemId),
      phaseName: str(r.phaseName, 'Phase 1'),
      subcontractorName: str(r.subcontractorName),
      newlyExecutedQty: num(r.newlyExecutedQty),
      notes: str(r.notes),
    }));

  // Parse 6_Petty_Cash_Custody
  const pcRows = s6 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s6) : [];
  const pettyCashCustodies: PettyCashCustody[] = [];
  const pettyCashExpenses: PettyCashExpense[] = [];
  const directExpenses: DirectExpense[] = [];

  pcRows.forEach((r, idx) => {
    const recType = str(r.recordType).toUpperCase();
    if (recType === 'CUSTODY' && str(r.custodyRef) !== '') {
      const statusRaw = str(r.status, 'Active');
      const status =
        statusRaw === 'Settled' || statusRaw === 'Carried Forward' ? statusRaw : 'Active';
      pettyCashCustodies.push({
        id: str(r.id, `cust-imp-${idx + 1}`),
        custodyRef: str(r.custodyRef),
        date: str(r.date, todayLocal()),
        supervisorName: str(r.supervisorName, projectInfo.siteSupervisor),
        issuedAmountInclVat: num(r.amountInclVat),
        status,
        settledAmountInclVat: num(r.settledAmountInclVat),
        carriedForwardAmountInclVat: num(r.carriedForwardAmountInclVat),
        settlementDate: str(r.settlementDate) || undefined,
        notes: str(r.notes, str(r.description)),
      });
    } else if (recType === 'EXPENSE' && str(r.description) !== '') {
      pettyCashExpenses.push({
        id: str(r.id, `exp-imp-${idx + 1}`),
        custodyId: str(r.custodyId),
        date: str(r.date, todayLocal()),
        description: str(r.description),
        category: str(r.category, 'General'),
        receiptRef: str(r.receiptRef),
        amountExclVat: num(r.amountExclVat),
        notes: str(r.notes),
        ...(['incl', 'excl', 'none'].includes(str(r.vatMode))
          ? {
              vatMode: str(r.vatMode) as 'incl' | 'excl' | 'none',
              amountInclVat: str(r.vatMode) === 'incl' ? num(r.amountInclVat) : undefined,
            }
          : {}),
      });
    } else if (recType === 'DIRECT_EXPENSE' && str(r.description) !== '') {
      const modeRaw = str(r.vatMode);
      const vatMode = (['incl', 'excl', 'none'].includes(modeRaw) ? modeRaw : 'none') as 'incl' | 'excl' | 'none';
      directExpenses.push({
        id: str(r.id, `dir-imp-${idx + 1}`),
        serialNo: str(r.custodyRef) || undefined,
        date: str(r.date, todayLocal()),
        description: str(r.description),
        category: str(r.category, 'General'),
        payee: str(r.supervisorName) || undefined,
        receiptRef: str(r.receiptRef),
        amountExclVat: num(r.amountExclVat),
        vatMode,
        amountInclVat: vatMode === 'incl' ? num(r.amountInclVat) : undefined,
        notes: str(r.notes),
      });
    }
  });

  const logRows = s8 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s8) : [];
  const validCategories = new Set([
    'project',
    'boq',
    'supply',
    'payment',
    'progress',
    'petty_cash',
    'snapshot',
    'excel',
  ]);
  const importedAuditLogs: AuditLogEntry[] = logRows
    .filter((r) => str(r.id) !== '' && (str(r.summaryEn) !== '' || str(r.summaryAr) !== ''))
    .map((r, idx) => {
      const cat = str(r.category, 'project');
      return {
        id: str(r.id, `log-imp-${idx + 1}`),
        timestamp: str(r.timestamp, new Date().toISOString()),
        category: (validCategories.has(cat) ? cat : 'project') as AuditLogEntry['category'],
        entityRef: str(r.entityRef) || undefined,
        amountFormatted: str(r.amountFormatted) || undefined,
        summaryEn: str(r.summaryEn, str(r.summaryAr)),
        summaryAr: str(r.summaryAr, str(r.summaryEn)),
      };
    });

  const subPayRows = s9 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s9) : [];
  const subcontractorPayments: SubcontractorPayment[] = subPayRows
    .filter((r) => str(r.subcontractorName) !== '' && num(r.amountInclVat) > 0)
    .map((r, idx) => ({
      id: str(r.id, `subpay-imp-${idx + 1}`),
      serialNo: str(r.serialNo) || undefined,
      date: str(r.date, todayLocal()),
      subcontractorName: str(r.subcontractorName),
      boqItemId: str(r.boqItemId) || undefined,
      phaseName: str(r.phaseName) || undefined,
      amountInclVat: num(r.amountInclVat),
      note: str(r.note),
    }));

  const receiptRows = s11 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s11) : [];
  const clientReceipts: ClientReceipt[] = receiptRows
    .filter((r) => num(r.amountInclVat) > 0)
    .map((r, idx) => ({
      id: str(r.id, `cr-imp-${idx + 1}`),
      serialNo: str(r.serialNo) || undefined,
      date: str(r.date, todayLocal()),
      phaseName: str(r.phaseName) || undefined,
      amountInclVat: num(r.amountInclVat),
      note: str(r.note),
    }));

  const rentalRows = s12 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s12) : [];
  const equipmentRentals: EquipmentRental[] = rentalRows
    .filter((r) => str(r.equipmentName) !== '')
    .map((r, idx) => {
      let boqItemId = str(r.boqItemId);
      if (!boqItemId && str(r.itemCode)) boqItemId = boqItems.find((b) => b.itemCode === str(r.itemCode))?.id ?? '';
      const payments = parseJsonField<PaymentInstallment[]>(r.paymentsJson) ?? [];
      return {
        id: str(r.id, `eq-imp-${idx + 1}`),
        serialNo: str(r.serialNo) || undefined,
        equipmentName: str(r.equipmentName),
        lessorName: str(r.lessorName),
        boqItemId: boqItemId || undefined,
        startDate: str(r.startDate, todayLocal()),
        returnDate: str(r.returnDate) || undefined,
        rateType: str(r.rateType) === 'monthly' ? 'monthly' : 'daily',
        rateExclVat: num(r.rateExclVat),
        payments: Array.isArray(payments) ? payments : [],
        notes: str(r.notes),
      };
    });

  const partnerRows = s10 ? XLSX.utils.sheet_to_json<Record<string, unknown>>(s10) : [];
  const partners: PartnerProfile[] = partnerRows
    .filter((r) => str(r.name) !== '')
    .map((r, idx) => {
      const roleRaw = str(r.role, 'subcontractor');
      const role: PartnerRole = roleRaw === 'supplier' ? 'supplier' : 'subcontractor';
      const entityRaw = str(r.entityType, 'company');
      const entityType: PartnerEntityType =
        entityRaw === 'individual' ? 'individual' : 'company';
      return {
        id: str(r.id, `partner-imp-${idx + 1}`),
        role,
        entityType,
        name: str(r.name),
        nationalId: str(r.nationalId) || undefined,
        mobile: str(r.mobile) || undefined,
        crNumber: str(r.crNumber) || undefined,
        contactPersonName: str(r.contactPersonName) || undefined,
        contactPersonPhone: str(r.contactPersonPhone) || undefined,
        vatRegistered:
          str(r.vatRegistered) === 'yes' ? true : str(r.vatRegistered) === 'no' ? false : undefined,
      };
    });

  return {
    state: {
      projectInfo,
      boqItems,
      materialRecipes,
      supplyDeliveries,
      procurementRequests,
      progressMeasurements,
      pettyCashCustodies,
      pettyCashExpenses,
      directExpenses,
      vatRemittances,
      variationOrders,
      subcontractorPayments,
      clientReceipts,
      equipmentRentals,
      partners,
    },
    importedAuditLogs,
  };
}

export function exportCustomReport(
  reportNumber: 1 | 2 | 3 | 4,
  state: ProjectState,
  filter: ReportFilter,
  lang: Language
): void {
  const wb = XLSX.utils.book_new();
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const dynamicTitle = buildDynamicReportTitle(reportNumber, state, filter, lang);
  const subtitle = `${state.projectInfo.quotationRef} · ${state.projectInfo.clientName} · ${
    lang === 'ar' ? 'تاريخ الإصدار:' : 'Issued:'
  } ${todayLocal()}`;
  const safeFileTitle =
    dynamicTitle
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 90) || `Report_${reportNumber}`;

  const boqMetrics = computeAllBoqMetrics(state).filter((m) => {
    if (filter.boqItemId && m.boqItem.id !== filter.boqItemId) return false;
    if (filter.supplierName && m.boqItem.primarySupplierName !== filter.supplierName)
      return false;
    if (filter.subcontractorName) {
      const matchesMain = m.boqItem.laborSubcontractorName === filter.subcontractorName;
      const matchesSplit = m.boqItem.laborSplits?.some(
        (sp) => sp.subcontractorName === filter.subcontractorName
      );
      if (!matchesMain && !matchesSplit) return false;
    }
    return true;
  });

  if (reportNumber === 1) {
    const kCode = lang === 'ar' ? 'رمز البند' : 'Item Code';
    const kDesc = lang === 'ar' ? 'الوصف' : 'Description';
    const kUnit = lang === 'ar' ? 'الوحدة' : 'Unit';
    const kQty = lang === 'ar' ? 'كمية العقد' : 'Contract Qty';
    const kSell = lang === 'ar' ? 'سعر المالك (شامل الضريبة)' : 'Owner Rate Incl. VAT';
    const kUnitCost = lang === 'ar' ? 'التكلفة للوحدة (شامل الضريبة)' : 'Direct Unit Cost Incl. VAT';
    const vatX = state.projectInfo.vatRate ?? 0.15;
    const kRatio = lang === 'ar' ? 'نسبة التكلفة %' : 'Cost Ratio %';
    const kTotalSell = lang === 'ar' ? 'قيمة العقد (شامل الضريبة)' : 'Contract Value Incl. VAT';
    const kTotalCost = lang === 'ar' ? 'التكلفة المباشرة (شامل الضريبة)' : 'Total Cost Incl. VAT';
    const kProfit = lang === 'ar' ? 'الهامش الإجمالي المخطط (قبل الضريبة)' : 'Planned gross profit (excl. VAT)';

    const masterRows: Record<string, unknown>[] = boqMetrics.map((m) => ({
      [kCode]: m.boqItem.itemCode,
      [kDesc]: lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn,
      [kUnit]: m.boqItem.unit,
      [kQty]: m.boqItem.contractQty,
      [kSell]: inclUnitPrice(m.boqItem.sellRateExclVat, vatX),
      [kUnitCost]: round2(m.totalDirectUnitCost * (1 + vatX)),
      [kRatio]: m.costRatioPct,
      [kTotalSell]: m.totalSellInclVat,
      [kTotalCost]: m.totalDirectCostInclVat,
      [kProfit]: m.expectedProfitExclVat,
    }));

    if (masterRows.length > 0) {
      masterRows.push({
        [kCode]: lang === 'ar' ? 'الإجمالي' : 'TOTAL',
        [kDesc]: '',
        [kUnit]: '',
        [kQty]: '',
        [kSell]: '',
        [kUnitCost]: '',
        [kRatio]: '',
        [kTotalSell]: round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0)),
        [kTotalCost]: round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0)),
        [kProfit]: round2(boqMetrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)),
      });
    }

    const filteredIds = new Set(boqMetrics.map((m) => m.boqItem.id));
    const recipeRows = state.materialRecipes
      .filter((r) => filteredIds.has(r.boqItemId))
      .map((r) => {
        const boq = state.boqItems.find((b) => b.id === r.boqItemId);
        return {
          [kCode]: boq?.itemCode ?? '',
          [lang === 'ar' ? 'المادة' : 'Material']: r.materialName,
          [kUnit]: r.unit,
          [lang === 'ar' ? 'الكمية لكل وحدة بند' : 'Qty / BOQ Unit']: r.qtyPerBoqUnit,
          [lang === 'ar' ? 'السعر المعتمد (شامل الضريبة)' : 'Approved Price Incl. VAT']:
            inclUnitPrice(r.approvedUnitPriceExclVat, vatX),
          [lang === 'ar' ? 'التكلفة لوحدة البند (شامل الضريبة)' : 'Cost / BOQ Unit Incl. VAT']: round2(
            r.qtyPerBoqUnit * inclUnitPrice(r.approvedUnitPriceExclVat, vatX)
          ),
        };
      });

    XLSX.utils.book_append_sheet(
      wb,
      executiveReportSheet(dynamicTitle, subtitle, masterRows, lang),
      lang === 'ar' ? 'جدول_الكميات_والهوامش' : 'BOQ_Profitability'
    );
    if (recipeRows.length > 0) {
      XLSX.utils.book_append_sheet(
        wb,
        executiveReportSheet(dynamicTitle, subtitle, recipeRows, lang),
        lang === 'ar' ? 'مكونات_المواد' : 'Materials_Breakdown'
      );
    }
    XLSX.writeFile(wb, `${safeFileTitle}.xlsx`);
    return;
  }

  if (reportNumber === 2) {
    const filteredMeasurements = state.progressMeasurements.filter((p) => {
      if (!matchesDateFilter(p.date, filter)) return false;
      if (filter.boqItemId && p.boqItemId !== filter.boqItemId) return false;
      if (filter.subcontractorName && p.subcontractorName !== filter.subcontractorName)
        return false;
      return true;
    });

    const kCode = lang === 'ar' ? 'رمز البند' : 'Item Code';
    const kDesc = lang === 'ar' ? 'الوصف' : 'Description';
    const kSub = lang === 'ar' ? 'المقاول' : 'Subcontractor';
    const kContract = lang === 'ar' ? 'كمية العقد' : 'Contract Qty';
    const kExec = lang === 'ar' ? 'المنفذ' : 'Executed Qty';
    const kRem = lang === 'ar' ? 'المتبقي' : 'Remaining Qty';
    const kPct = lang === 'ar' ? 'الإنجاز %' : 'Completion %';
    const kExcl = lang === 'ar' ? 'المستحق (بدون ضريبة)' : 'Payable Excl. VAT';
    const kIncl = lang === 'ar' ? 'المستحق (شامل 15%)' : 'Payable Incl. 15% VAT';

    const summaryRows: Record<string, unknown>[] = boqMetrics.map((m) => {
      const itemMeasurements = filteredMeasurements.filter(
        (p) => p.boqItemId === m.boqItem.id
      );
      const filteredExec = round2(
        itemMeasurements.reduce((s, p) => s + p.newlyExecutedQty, 0)
      );
      const payableExcl = round2(
        itemMeasurements.reduce(
          (s, p) =>
            s +
            p.newlyExecutedQty * getSubcontractorRateForItem(m.boqItem, p.subcontractorName),
          0
        )
      );
      const contractorDisplay =
        filter.subcontractorName ||
        (m.boqItem.laborSplits && m.boqItem.laborSplits.length > 0
          ? m.boqItem.laborSplits.map((sp) => sp.subcontractorName).join(' / ')
          : m.boqItem.laborSubcontractorName);
      return {
        [kCode]: m.boqItem.itemCode,
        [kDesc]: lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn,
        [kSub]: contractorDisplay,
        [kContract]: m.boqItem.contractQty,
        [kExec]: filteredExec,
        [kRem]: m.remainingQty,
        [kPct]: m.completionPct,
        [kExcl]: payableExcl,
        [kIncl]: round2(itemMeasurements.reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0)),
      };
    });

    if (summaryRows.length > 0) {
      const sumExcl = round2(
        summaryRows.reduce((s, r) => s + Number(r[kExcl] || 0), 0)
      );
      const sumIncl = round2(
        summaryRows.reduce((s, r) => s + Number(r[kIncl] || 0), 0)
      );
      summaryRows.push({
        [kCode]: lang === 'ar' ? 'الإجمالي' : 'TOTAL',
        [kDesc]: '',
        [kSub]: '',
        [kContract]: '',
        [kExec]: '',
        [kRem]: '',
        [kPct]: '',
        [kExcl]: sumExcl,
        [kIncl]: sumIncl,
      });
    }

    const kDate = lang === 'ar' ? 'التاريخ' : 'Date';
    const kPhase = lang === 'ar' ? 'المستخلص' : 'Phase';
    const kRate = lang === 'ar' ? 'سعر الوحدة' : 'Unit Rate';
    const kNotes = lang === 'ar' ? 'ملاحظات' : 'Notes';

    const logRows: Record<string, unknown>[] = filteredMeasurements.map((p) => {
      const boq = state.boqItems.find((b) => b.id === p.boqItemId);
      const rate = boq ? getSubcontractorRateForItem(boq, p.subcontractorName) : 0;
      const payableExcl = round2(p.newlyExecutedQty * rate);
      return {
        [kDate]: p.date,
        [kCode]: boq?.itemCode ?? '',
        [kPhase]: p.phaseName,
        [kSub]: p.subcontractorName,
        [kExec]: p.newlyExecutedQty,
        [kRate]: rate,
        [kExcl]: payableExcl,
        [kIncl]: getMeasurementPayable(state, p).incl,
        [kNotes]: p.notes,
      };
    });

    if (logRows.length > 0) {
      logRows.push({
        [kDate]: lang === 'ar' ? 'الإجمالي' : 'TOTAL',
        [kCode]: '',
        [kPhase]: '',
        [kSub]: '',
        [kExec]: round2(logRows.reduce((s, r) => s + Number(r[kExec] || 0), 0)),
        [kRate]: '',
        [kExcl]: round2(logRows.reduce((s, r) => s + Number(r[kExcl] || 0), 0)),
        [kIncl]: round2(logRows.reduce((s, r) => s + Number(r[kIncl] || 0), 0)),
        [kNotes]: '',
      });
    }

    XLSX.utils.book_append_sheet(
      wb,
      executiveReportSheet(dynamicTitle, subtitle, logRows, lang),
      lang === 'ar' ? 'سجل_القياسات' : 'Measurement_Log'
    );
    XLSX.utils.book_append_sheet(
      wb,
      executiveReportSheet(dynamicTitle, subtitle, summaryRows, lang),
      lang === 'ar' ? 'ملخص_الإنجاز' : 'Progress_Summary'
    );
    XLSX.writeFile(wb, `${safeFileTitle}.xlsx`);
    return;
  }

  if (reportNumber === 3) {
    const supplies = computeSupplyMetrics(state).filter((s) => {
      if (!matchesDateFilter(s.delivery.date, filter)) return false;
      if (filter.boqItemId && s.delivery.boqItemId !== filter.boqItemId) return false;
      if (filter.supplierName && s.delivery.supplierName !== filter.supplierName) return false;
      return true;
    });

    const kDate = lang === 'ar' ? 'التاريخ' : 'Date';
    const kCode = lang === 'ar' ? 'البند' : 'BOQ Code';
    const kMat = lang === 'ar' ? 'المادة' : 'Material';
    const kSup = lang === 'ar' ? 'المورد' : 'Supplier';
    const kQty = lang === 'ar' ? 'الكمية' : 'Qty';
    const kExcl = lang === 'ar' ? 'الصافي (بدون ضريبة)' : 'Excl. VAT';
    const kIncl = lang === 'ar' ? 'الإجمالي (شامل 15%)' : 'Incl. 15% VAT';
    const kPaid = lang === 'ar' ? 'المدفوع' : 'Paid';
    const kRem = lang === 'ar' ? 'المتبقي' : 'Balance Due';

    const ledgerRows: Record<string, unknown>[] = supplies.map((s) => ({
      [kDate]: s.delivery.date,
      [kCode]: s.boqItem?.itemCode ?? '',
      [kMat]: s.material?.materialName ?? '',
      [kSup]: s.delivery.supplierName,
      [kQty]: s.delivery.deliveredQty,
      [kExcl]: s.totalExclVat,
      [kIncl]: s.totalInclVat,
      [kPaid]: s.paidAmountInclVat,
      [kRem]: s.remainingBalanceInclVat,
    }));

    if (ledgerRows.length > 0) {
      ledgerRows.push({
        [kDate]: lang === 'ar' ? 'الإجمالي' : 'TOTAL',
        [kCode]: '',
        [kMat]: '',
        [kSup]: '',
        [kQty]: '',
        [kExcl]: round2(supplies.reduce((s, r) => s + r.totalExclVat, 0)),
        [kIncl]: round2(supplies.reduce((s, r) => s + r.totalInclVat, 0)),
        [kPaid]: round2(supplies.reduce((s, r) => s + r.paidAmountInclVat, 0)),
        [kRem]: round2(supplies.reduce((s, r) => s + r.remainingBalanceInclVat, 0)),
      });
    }

    const varianceRows = computeMaterialVariances(state)
      .filter((v) => !filter.boqItemId || v.boqItemId === filter.boqItemId)
      .map((v) => ({
        [kCode]: v.itemCode,
        [kMat]: v.materialName,
        [lang === 'ar' ? 'احتياج العقد' : 'Contract Req.']: v.totalRequiredContractQty,
        [lang === 'ar' ? 'المورد التراكمي' : 'Delivered']: v.cumulativeDeliveredQty,
        [lang === 'ar' ? 'التوريد %' : 'Supply %']: v.materialSupplyPct,
        [lang === 'ar' ? 'الإنجاز %' : 'Progress %']: v.itemWorkProgressPct,
        [lang === 'ar' ? 'الفارق %' : 'Variance %']: v.variancePct,
        [lang === 'ar' ? 'الحالة' : 'Status']: v.isOverConsumed
          ? lang === 'ar'
            ? 'يتطلب مراجعة'
            : 'Needs Review'
          : lang === 'ar'
          ? 'متوازن'
          : 'Balanced',
      }));

    XLSX.utils.book_append_sheet(
      wb,
      executiveReportSheet(dynamicTitle, subtitle, ledgerRows, lang),
      lang === 'ar' ? 'كشف_التوريد_والسداد' : 'Supply_Payment_Ledger'
    );
    if (varianceRows.length > 0) {
      XLSX.utils.book_append_sheet(
        wb,
        executiveReportSheet(dynamicTitle, subtitle, varianceRows, lang),
        lang === 'ar' ? 'مقارنة_الاستهلاك' : 'Consumption_Variance'
      );
    }
    XLSX.writeFile(wb, `${safeFileTitle}.xlsx`);
    return;
  }

  // Report 4: Petty Cash
  const summary = computePettyCashSummary(state);
  const filteredCustodies = state.pettyCashCustodies.filter((c) =>
    matchesDateFilter(c.date, filter)
  );
  const filteredExpenses = state.pettyCashExpenses.filter((e) =>
    matchesDateFilter(e.date, filter)
  );

  const kDate = lang === 'ar' ? 'التاريخ' : 'Date';
  const kRef = lang === 'ar' ? 'مرجع العهدة' : 'Custody Ref';
  const kDesc = lang === 'ar' ? 'البيان' : 'Description';
  const kCat = lang === 'ar' ? 'التصنيف' : 'Category';
  const kReceipt = lang === 'ar' ? 'رقم الإيصال' : 'Receipt Ref';
  const kExcl = lang === 'ar' ? 'الصافي (بدون ضريبة)' : 'Excl. VAT';
  const kIncl = lang === 'ar' ? 'الإجمالي (شامل 15%)' : 'Incl. 15% VAT';

  const expenseRows: Record<string, unknown>[] = filteredExpenses.map((e) => {
    const c = state.pettyCashCustodies.find((cu) => cu.id === e.custodyId);
    const amounts = getExpenseAmounts(e, vatRate);
    return {
      [kDate]: e.date,
      [kRef]: c?.custodyRef ?? '',
      [kDesc]: e.description,
      [kCat]: localizeCategory(e.category, lang),
      [kReceipt]: e.receiptRef,
      [kExcl]: e.amountExclVat,
      [kIncl]: amounts.incl,
    };
  });

  if (expenseRows.length > 0) {
    expenseRows.push({
      [kDate]: lang === 'ar' ? 'الإجمالي' : 'TOTAL',
      [kRef]: '',
      [kDesc]: '',
      [kCat]: '',
      [kReceipt]: '',
      [kExcl]: round2(filteredExpenses.reduce((s, e) => s + e.amountExclVat, 0)),
      [kIncl]: round2(
        filteredExpenses.reduce((s, e) => s + getExpenseAmounts(e, vatRate).incl, 0)
      ),
    });
  }

  const custodyRows = filteredCustodies.map((c) => ({
    [kRef]: c.custodyRef,
    [kDate]: c.date,
    [lang === 'ar' ? 'المشرف' : 'Supervisor']: c.supervisorName,
    [lang === 'ar' ? 'قيمة العهدة (شامل 15%)' : 'Issued (Incl. VAT)']: c.issuedAmountInclVat,
    [lang === 'ar' ? 'المصفى' : 'Settled']: c.settledAmountInclVat,
    [lang === 'ar' ? 'المرحل على الذمة' : 'Carried Forward']: c.carriedForwardAmountInclVat,
    [lang === 'ar' ? 'الحالة' : 'Status']: c.status,
  }));

  const summarySheet = [
    {
      [lang === 'ar' ? 'البند' : 'Metric']:
        lang === 'ar'
          ? 'الحد الأقصى لعهدة المرحلة (شامل 15%)'
          : 'Max Phase Petty Cash (Incl. 15% VAT)',
      [lang === 'ar' ? 'القيمة' : 'Amount']: summary.maxPhaseInclVat,
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']:
        lang === 'ar'
          ? 'إجمالي العهد المصدرة (شامل 15%)'
          : 'Total Issued Custody (Incl. 15% VAT)',
      [lang === 'ar' ? 'القيمة' : 'Amount']: summary.totalIssuedInclVat,
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']:
        lang === 'ar'
          ? 'إجمالي المصروف الفعلي (شامل 15%)'
          : 'Total Spent Expenses (Incl. 15% VAT)',
      [lang === 'ar' ? 'القيمة' : 'Amount']: summary.totalSpentInclVat,
    },
    {
      [lang === 'ar' ? 'البند' : 'Metric']:
        lang === 'ar' ? 'المرحل على ذمة المشرف' : 'Carried Forward on Supervisor',
      [lang === 'ar' ? 'القيمة' : 'Amount']: summary.totalCarriedForwardInclVat,
    },
  ];

  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(dynamicTitle, subtitle, expenseRows, lang),
    lang === 'ar' ? 'المصروفات' : 'Expenses'
  );
  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(dynamicTitle, subtitle, custodyRows, lang),
    lang === 'ar' ? 'العهد' : 'Custodies'
  );
  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(dynamicTitle, subtitle, summarySheet, lang),
    lang === 'ar' ? 'ملخص_السقف' : 'Summary'
  );
  XLSX.writeFile(wb, `${safeFileTitle}.xlsx`);
}

export function exportAccountStatementExcel(payload: {
  type: 'subcontractor' | 'supplier';
  partyName: string;
  quotationRef: string;
  lang: Language;
  summaryRows: Array<{ label: string; value: string | number }>;
  detailRows: Record<string, unknown>[];
  detailSheetName: string;
  transactionRows: Record<string, unknown>[];
  transactionSheetName: string;
}): void {
  const wb = XLSX.utils.book_new();
  const title =
    payload.lang === 'ar'
      ? `${payload.type === 'subcontractor' ? 'كشف حساب المقاول' : 'كشف حساب المورد'}: ${
          payload.partyName
        } - ${payload.quotationRef}`
      : `${payload.type === 'subcontractor' ? 'Subcontractor Statement' : 'Supplier Statement'}: ${
          payload.partyName
        } - ${payload.quotationRef}`;
  const subtitle = `${
    payload.lang === 'ar' ? 'تاريخ الإصدار:' : 'Issued:'
  } ${todayLocal()}`;

  const summarySheetRows = payload.summaryRows.map((r) => ({
    [payload.lang === 'ar' ? 'البيان' : 'Item']: r.label,
    [payload.lang === 'ar' ? 'القيمة' : 'Value']: r.value,
  }));

  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(title, subtitle, summarySheetRows, payload.lang),
    payload.lang === 'ar' ? 'ملخص_الحساب' : 'Statement_Summary'
  );
  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(title, subtitle, payload.detailRows, payload.lang),
    payload.detailSheetName.slice(0, 31)
  );
  XLSX.utils.book_append_sheet(
    wb,
    executiveReportSheet(title, subtitle, payload.transactionRows, payload.lang),
    payload.transactionSheetName.slice(0, 31)
  );

  const safeTitle = title
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  XLSX.writeFile(wb, `${safeTitle}.xlsx`);
}
