import {
  ComputedBoqMetrics,
  ComputedEquipmentRentalMetrics,
  ComputedSupplyMetrics,
  Language,
  PettyCashCustody,
  ProgressMeasurement,
  ProjectState,
} from '../types';
import {
  computeEquipmentRentalMetrics,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getBillableQtyMap,
  getEffectiveLaborUnitRate,
  getMeasurementPayable,
  getPartnerVatRate,
  getSubcontractorRateForItem,
  round2,
  formatUnitPrice,
  lineAmounts,
} from './calculations';
import { computeClientCollectionsSummary } from './settlementLedger';
import { todayLocal } from './date';
import { BriefValueTone, QuickBriefData } from '../components/ui/QuickBriefModal';

function projectHeaderName(state: ProjectState, lang: Language): string {
  return lang === 'ar'
    ? state.projectInfo.projectNameAr || state.projectInfo.projectNameEn
    : state.projectInfo.projectNameEn || state.projectInfo.projectNameAr;
}

/**
 * Computes exact live client collected amount attributable to a specific BOQ item
 * by applying each phase's real collection ratio (including FIFO general receipts)
 * from computeClientCollectionsSummary to the item's executed gross value in that phase.
 */
function computeClientCollectedForBoqItem(
  state: ProjectState,
  boqItemId: string,
  sellRateExclVat: number
): { executedGrossInclVat: number; collectedInclVat: number; remainingInclVat: number } {
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const itemPms = state.progressMeasurements.filter((p) => p.boqItemId === boqItemId);
  if (itemPms.length === 0) {
    return { executedGrossInclVat: 0, collectedInclVat: 0, remainingInclVat: 0 };
  }

  const clientSummary = computeClientCollectionsSummary(state);
  const phaseMap = new Map(clientSummary.phases.map((ph) => [ph.phaseName, ph]));
  const billable = getBillableQtyMap(state);

  let executedGrossInclVat = 0;
  let collectedInclVat = 0;

  for (const pm of itemPms) {
    const pmGross = lineAmounts(billable.get(pm.id) ?? 0, sellRateExclVat, vatRate).incl;
    executedGrossInclVat = round2(executedGrossInclVat + pmGross);
    const phaseInfo = phaseMap.get(pm.phaseName.trim() || '—');
    if (phaseInfo && phaseInfo.grossInclVat > 0) {
      const ratio = Math.min(1, Math.max(0, phaseInfo.collectedInclVat / phaseInfo.grossInclVat));
      collectedInclVat = round2(collectedInclVat + pmGross * ratio);
    } else if (clientSummary.totalGrossInclVat > 0) {
      const overallRatio = Math.min(
        1,
        Math.max(0, clientSummary.totalCollectedInclVat / clientSummary.totalGrossInclVat)
      );
      collectedInclVat = round2(collectedInclVat + pmGross * overallRatio);
    }
  }

  collectedInclVat = round2(Math.min(executedGrossInclVat, collectedInclVat));

  return {
    executedGrossInclVat,
    collectedInclVat,
    remainingInclVat: round2(Math.max(0, executedGrossInclVat - collectedInclVat)),
  };
}

export function buildBoqItemBrief(
  state: ProjectState,
  metric: ComputedBoqMetrics,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const vatRateB = state.projectInfo.vatRate ?? 0.15;
  const item = metric.boqItem;
  const isLaborOnly =
    state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only';

  const valueTone: BriefValueTone =
    metric.riskLevel === 'loss'
      ? 'red'
      : metric.riskLevel === 'high' || metric.riskLevel === 'medium'
      ? 'violet'
      : 'emerald';

  // Actual supplied materials on this BOQ item
  const itemDeliveries = state.supplyDeliveries.filter((d) => d.boqItemId === item.id);
  const actualSuppliedInclVat = round2(
    itemDeliveries.reduce(
      (sum, d) =>
        sum + lineAmounts(d.deliveredQty, d.actualUnitPriceExclVat, getPartnerVatRate(state, 'supplier', d.supplierName)).incl,
      0
    )
  );
  const actualSuppliedPaidInclVat = round2(
    itemDeliveries.reduce(
      (sum, d) => sum + d.payments.reduce((ps, p) => ps + p.amountInclVat, 0),
      0
    )
  );

  // Contractor earned & paid on this BOQ item
  const itemPms = state.progressMeasurements.filter((p) => p.boqItemId === item.id);
  const contractorEarnedInclVat = round2(
    itemPms.reduce((sum, pm) => sum + getMeasurementPayable(state, pm).incl, 0)
  );
  const contractorPaidInclVat = round2(
    (state.subcontractorPayments ?? [])
      .filter((p) => p.boqItemId === item.id)
      .reduce((sum, p) => sum + p.amountInclVat, 0)
  );

  const totalActualSpentInclVat = round2(actualSuppliedInclVat + contractorEarnedInclVat);
  const clientPosition = computeClientCollectedForBoqItem(state, item.id, item.sellRateExclVat);

  const contractorDisplay =
    item.laborSplits && item.laborSplits.length > 1
      ? item.laborSplits.map((sp) => sp.subcontractorName).filter(Boolean).join(' · ')
      : (item.laborSplits?.[0]?.subcontractorName ?? item.laborSubcontractorName) || '—';

  const profileRows = [
    {
      label: isAr ? 'النطاق' : 'Scope',
      value: isLaborOnly
        ? isAr
          ? 'مصنعية فقط'
          : 'Labor Only'
        : isAr
        ? 'توريد وتركيب'
        : 'Supply & Install',
    },
    {
      label: isAr ? 'المقاول' : 'Contractor',
      value: contractorDisplay,
    },
    ...(!isLaborOnly
      ? [
          {
            label: isAr ? 'المورد الأساسي' : 'Primary Supplier',
            value: item.primarySupplierName || '—',
          },
        ]
      : []),
    {
      label: isAr ? 'كمية العقد × سعر المالك شامل الضريبة' : 'Contract qty × owner rate incl. VAT',
      value: `${formatNumber(item.contractQty)} ${item.unit} × ${formatUnitPrice(item.sellRateExclVat, vatRateB)} = ${formatCurrency(metric.totalSellInclVat, currency)}`,
    },
    {
      label: isAr ? 'تكلفة الوحدة شامل الضريبة (مواد + مصنعية)' : 'Unit cost incl. VAT (mat + labor)',
      value: isLaborOnly
        ? `${formatNumber(round2(getEffectiveLaborUnitRate(item) * (1 + vatRateB)))} (${metric.costRatioPct.toFixed(1)}%)`
        : `${formatNumber(round2(metric.materialUnitCost * (1 + vatRateB)))} + ${formatNumber(round2(getEffectiveLaborUnitRate(item) * (1 + vatRateB)))} = ${formatNumber(round2(metric.totalDirectUnitCost * (1 + vatRateB)))} (${metric.costRatioPct.toFixed(1)}%)`,
      tone: valueTone,
    },
  ];

  const liveRows = [
    {
      label: isAr ? 'الكمية المنفذة' : 'Executed Qty',
      value: `${formatNumber(metric.cumulativeExecutedQty)} / ${formatNumber(item.contractQty)} ${item.unit}`,
    },
    ...(!isLaborOnly
      ? [
          {
            label: isAr ? 'المواد الموردة (فعلي)' : 'Materials Supplied',
            value: `${formatCurrency(actualSuppliedInclVat, currency)} (${isAr ? 'مسدد' : 'paid'}: ${formatCurrency(actualSuppliedPaidInclVat, currency)})`,
          },
        ]
      : []),
    {
      label: isAr ? 'مستحق المقاول عن الإنجاز' : 'Contractor Earned',
      value: formatCurrency(contractorEarnedInclVat, currency),
    },
    {
      label: isAr ? 'المدفوع للمقاول على البند' : 'Paid to Contractor',
      value: formatCurrency(contractorPaidInclVat, currency),
      tone: 'emerald' as BriefValueTone,
    },
    {
      label: isAr ? 'إجمالي المصروف الفعلي' : 'Total Actual Spend',
      value: formatCurrency(totalActualSpentInclVat, currency),
      tone: (totalActualSpentInclVat > metric.totalDirectCostInclVat && metric.totalDirectCostInclVat > 0
        ? 'red'
        : totalActualSpentInclVat >= metric.totalDirectCostInclVat * 0.85 && metric.totalDirectCostInclVat > 0
        ? 'violet'
        : 'emerald') as BriefValueTone,
    },
    {
      label: isAr ? 'قيمة المنجز (للمالك)' : 'Executed Value (Client)',
      value: formatCurrency(clientPosition.executedGrossInclVat, currency),
    },
    {
      label: isAr ? 'المحصّل من المالك' : 'Collected from Client',
      value: formatCurrency(clientPosition.collectedInclVat, currency),
      tone: (clientPosition.collectedInclVat > 0 ? 'emerald' : 'default') as BriefValueTone,
    },
    {
      label: isAr ? 'المتبقي لدى المالك' : 'Pending from Client',
      value: formatCurrency(clientPosition.remainingInclVat, currency),
      tone: (clientPosition.remainingInclVat > 0.01 ? 'violet' : 'emerald') as BriefValueTone,
    },
  ];

  return {
    title: isAr ? item.descriptionAr || item.descriptionEn : item.descriptionEn || item.descriptionAr,
    code: item.itemCode,
    projectName: projectHeaderName(state, lang),
    asOfDate: todayLocal(),
    progressPct: metric.completionPct,
    progressLabel: isAr ? 'نسبة الإنجاز الفعلي' : 'Actual Completion',
    kpis: [
      {
        label: isAr ? 'قيمة البند' : 'Item Value',
        value: formatCurrency(metric.totalSellExclVat, currency),
        subValue: `${formatNumber(item.contractQty)} ${item.unit}`,
      },
      {
        label: isAr ? 'التكلفة المباشرة المخططة' : 'Planned direct cost',
        value: formatCurrency(metric.totalDirectCostExclVat, currency),
        subValue: `${metric.costRatioPct.toFixed(1)}%`,
        tone: valueTone,
      },
      {
        label: isAr ? 'الهامش الإجمالي المخطط' : 'Planned gross profit',
        value: formatCurrency(metric.expectedProfitExclVat, currency),
        subValue: `${(100 - metric.costRatioPct).toFixed(1)}%`,
        tone: valueTone,
      },
    ],
    sections: [
      {
        title: isAr ? 'بيانات البند الأساسية' : 'Item Profile',
        rows: profileRows,
      },
      {
        title: isAr ? 'الموقف التنفيذي والمالي الحالي' : 'Live Execution & Financial Status',
        rows: liveRows,
      },
    ],
  };
}

export function buildSupplyDeliveryBrief(
  state: ProjectState,
  sm: ComputedSupplyMetrics,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const boq = sm.boqItem ?? state.boqItems.find((b) => b.id === sm.delivery.boqItemId);
  const mat = sm.material ?? state.materialRecipes.find((m) => m.id === sm.delivery.materialId);
  const boqLabel = boq
    ? isAr
      ? boq.descriptionAr || boq.itemCode
      : boq.descriptionEn || boq.itemCode
    : '—';

  const remainingTone: BriefValueTone =
    sm.remainingBalanceInclVat <= 0.01
      ? 'emerald'
      : sm.paymentStatus === 'Partially Paid'
      ? 'violet'
      : 'red';

  const priceTone: BriefValueTone =
    mat && sm.delivery.actualUnitPriceExclVat > mat.approvedUnitPriceExclVat
      ? 'red'
      : 'emerald';

  return {
    title: mat?.materialName || (isAr ? 'توريد مادة' : 'Material Delivery'),
    code: sm.delivery.serialNo || boq?.itemCode,
    projectName: projectHeaderName(state, lang),
    asOfDate: sm.delivery.date,
    kpis: [
      {
        label: isAr ? 'إجمالي التوريد' : 'Total Supply',
        value: formatCurrency(sm.totalInclVat, currency),
        subValue: `${formatNumber(sm.delivery.deliveredQty)} ${mat?.unit || ''}`,
      },
      {
        label: isAr ? 'المدفوع' : 'Paid',
        value: formatCurrency(sm.paidAmountInclVat, currency),
        tone: 'emerald',
      },
      {
        label: isAr ? 'المتبقي' : 'Remaining',
        value: formatCurrency(sm.remainingBalanceInclVat, currency),
        tone: remainingTone,
      },
    ],
    sections: [
      {
        title: isAr ? 'تفاصيل التوريد' : 'Delivery Details',
        rows: [
          { label: isAr ? 'البند' : 'BOQ Item', value: boqLabel },
          {
            label: isAr ? 'المورد' : 'Supplier',
            value: sm.delivery.isAlternativeSupplier
              ? `${sm.delivery.supplierName} (${isAr ? 'بديل' : 'Alt'})`
              : sm.delivery.supplierName || '—',
          },
          {
            label: isAr ? 'الكمية الموردة' : 'Delivered Qty',
            value: `${formatNumber(sm.delivery.deliveredQty)} ${mat?.unit || ''}`,
          },
          {
            label: isAr ? 'سعر الوحدة شامل الضريبة' : 'Unit price incl. VAT',
            value: formatUnitPrice(sm.delivery.actualUnitPriceExclVat, state.projectInfo.vatRate ?? 0.15),
            tone: priceTone,
          },
          ...(mat
            ? [
                {
                  label: isAr ? 'السعر المعتمد شامل الضريبة' : 'Approved price incl. VAT',
                  value: formatUnitPrice(mat.approvedUnitPriceExclVat, state.projectInfo.vatRate ?? 0.15),
                },
              ]
            : []),
          {
            label: isAr ? 'قبل الضريبة / الضريبة' : 'Excl. VAT / VAT',
            value: `${formatCurrency(sm.totalExclVat, currency)} + ${formatCurrency(sm.vatAmount, currency)}`,
          },
          {
            label: isAr ? 'عدد الدفعات' : 'Payments Count',
            value: String(sm.delivery.payments.length),
          },
          ...(sm.delivery.notes ? [{ label: isAr ? 'ملاحظات' : 'Notes', value: sm.delivery.notes }] : []),
        ],
      },
    ],
  };
}

export function buildEquipmentRentalBrief(
  state: ProjectState,
  rm: ComputedEquipmentRentalMetrics,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const r = rm.rental;
  const boqLabel = rm.boqItem
    ? isAr
      ? rm.boqItem.descriptionAr || rm.boqItem.itemCode
      : rm.boqItem.descriptionEn || rm.boqItem.itemCode
    : null;
  const remTone: BriefValueTone =
    rm.remainingBalanceInclVat <= 0.01 ? 'emerald' : rm.paidAmountInclVat > 0 ? 'violet' : 'red';

  return {
    title: r.equipmentName,
    code: r.serialNo,
    projectName: projectHeaderName(state, lang),
    asOfDate: todayLocal(),
    kpis: [
      {
        label: isAr ? 'الإيجار المستحق' : 'Accrued Rental',
        value: formatCurrency(rm.totalInclVat, currency),
        subValue: `${rm.activeDays} ${isAr ? 'يوم' : 'days'}`,
      },
      {
        label: isAr ? 'المدفوع' : 'Paid',
        value: formatCurrency(rm.paidAmountInclVat, currency),
        tone: 'emerald',
      },
      {
        label: isAr ? 'المتبقي' : 'Remaining',
        value: formatCurrency(rm.remainingBalanceInclVat, currency),
        tone: remTone,
      },
    ],
    sections: [
      {
        title: isAr ? 'بيانات التأجير' : 'Rental Summary',
        rows: [
          { label: isAr ? 'المؤجّر' : 'Lessor', value: r.lessorName },
          ...(boqLabel ? [{ label: isAr ? 'البند المرتبط' : 'BOQ Item', value: boqLabel }] : []),
          {
            label: isAr ? 'الحالة' : 'Status',
            value: rm.isActive
              ? isAr
                ? 'بالموقع حالياً'
                : 'On Site'
              : isAr
              ? 'تم الإرجاع'
              : 'Returned',
          },
          {
            label: isAr ? 'الفترة' : 'Period',
            value: `${r.startDate} → ${r.returnDate || (isAr ? 'حتى اليوم' : 'Present')}`,
          },
          {
            label: isAr ? 'سعر التأجير شامل الضريبة' : 'Rate incl. VAT',
            value: `${formatUnitPrice(r.rateExclVat, state.projectInfo.vatRate ?? 0.15)} / ${
              r.rateType === 'monthly' ? (isAr ? 'شهر' : 'mo') : isAr ? 'يوم' : 'day'
            }`,
          },
          {
            label: isAr ? 'المعدل اليومي الفعلي' : 'Effective Daily Rate',
            value: formatCurrency(rm.dailyRateExclVat, currency),
          },
          {
            label: isAr ? 'الإجمالي قبل الضريبة' : 'Total Excl. VAT',
            value: formatCurrency(rm.totalExclVat, currency),
          },
          ...(r.notes ? [{ label: isAr ? 'ملاحظات' : 'Notes', value: r.notes }] : []),
        ],
      },
    ],
  };
}

export function buildProgressBrief(
  state: ProjectState,
  pm: ProgressMeasurement,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const pay = getMeasurementPayable(state, pm);
  const laborRate = boq ? getSubcontractorRateForItem(boq, pm.subcontractorName) : 0;
  const clientGrossIncl = lineAmounts(getBillableQtyMap(state).get(pm.id) ?? 0, boq?.sellRateExclVat ?? 0, vatRate).incl;
  const totalExecutedOnItem = round2(
    state.progressMeasurements
      .filter((p) => p.boqItemId === pm.boqItemId)
      .reduce((s, p) => s + p.newlyExecutedQty, 0)
  );
  const completionPct =
    boq && boq.contractQty > 0 ? round2((totalExecutedOnItem / boq.contractQty) * 100) : 0;

  return {
    title: boq
      ? isAr
        ? boq.descriptionAr || boq.itemCode
        : boq.descriptionEn || boq.itemCode
      : '—',
    code: pm.serialNo || boq?.itemCode,
    projectName: projectHeaderName(state, lang),
    asOfDate: pm.date,
    progressPct: completionPct,
    progressLabel: isAr ? 'الإنجاز التراكمي للبند' : 'Cumulative Item Progress',
    kpis: [
      {
        label: isAr ? 'الكمية المنفذة' : 'Executed Qty',
        value: `${formatNumber(pm.newlyExecutedQty)} ${boq?.unit || ''}`,
      },
      {
        label: isAr ? 'قيمة المطالبة (للمالك)' : 'Client Claim Value',
        value: formatCurrency(clientGrossIncl, currency),
        tone: 'emerald',
      },
      {
        label: isAr ? 'مستحق المقاول' : 'Contractor Due',
        value: formatCurrency(pay.incl, currency),
      },
    ],
    sections: [
      {
        title: isAr ? 'تفاصيل القياس' : 'Measurement Details',
        rows: [
          { label: isAr ? 'المستخلص' : 'Certificate', value: pm.phaseName },
          { label: isAr ? 'المقاول' : 'Contractor', value: pm.subcontractorName || '—' },
          {
            label: isAr ? 'سعر المقاول المطبّق' : 'Applied Contractor Rate',
            value: formatCurrency(laborRate, currency),
          },
          {
            label: isAr ? 'إجمالي المنفذ على البند' : 'Cumulative Executed',
            value: `${formatNumber(totalExecutedOnItem)} / ${formatNumber(boq?.contractQty ?? 0)} ${boq?.unit || ''}`,
          },
          ...(pm.notes ? [{ label: isAr ? 'ملاحظات' : 'Notes', value: pm.notes }] : []),
        ],
      },
    ],
  };
}

export function buildCustodyBrief(
  state: ProjectState,
  custody: PettyCashCustody,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const expenses = state.pettyCashExpenses.filter((e) => e.custodyId === custody.id);
  const spentIncl = round2(expenses.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
  const remaining =
    custody.status === 'Settled'
      ? 0
      : custody.status === 'Carried Forward'
      ? custody.carriedForwardAmountInclVat
      : round2(custody.issuedAmountInclVat - spentIncl);
  const utilPct =
    custody.issuedAmountInclVat > 0 ? round2((spentIncl / custody.issuedAmountInclVat) * 100) : 0;

  const spendTone: BriefValueTone =
    utilPct > 100 ? 'red' : utilPct >= 80 ? 'violet' : 'emerald';

  return {
    title: custody.supervisorName,
    code: custody.custodyRef,
    projectName: projectHeaderName(state, lang),
    asOfDate: todayLocal(),
    progressPct: utilPct,
    progressLabel: isAr ? 'نسبة الصرف من العهدة' : 'Custody Utilization',
    kpis: [
      {
        label: isAr ? 'قيمة العهدة' : 'Issued',
        value: formatCurrency(custody.issuedAmountInclVat, currency),
      },
      {
        label: isAr ? 'المصروف' : 'Spent',
        value: formatCurrency(spentIncl, currency),
        tone: spendTone,
      },
      {
        label: isAr ? 'المتبقي' : 'Remaining',
        value: formatCurrency(remaining, currency),
        tone: remaining < 0 ? 'red' : remaining > 0 ? 'violet' : 'emerald',
      },
    ],
    sections: [
      {
        title: isAr ? 'تفاصيل العهدة' : 'Custody Summary',
        rows: [
          { label: isAr ? 'تاريخ الصرف' : 'Issue Date', value: custody.date },
          {
            label: isAr ? 'الحالة' : 'Status',
            value:
              custody.status === 'Settled'
                ? isAr
                  ? 'مصفّاة'
                  : 'Settled'
                : custody.status === 'Carried Forward'
                ? isAr
                  ? 'مرحّلة'
                  : 'Carried Forward'
                : isAr
                ? 'نشطة'
                : 'Active',
          },
          ...(custody.settlementDate
            ? [{ label: isAr ? 'تاريخ التصفية' : 'Settlement Date', value: custody.settlementDate }]
            : []),
          { label: isAr ? 'عدد المصروفات' : 'Expenses Count', value: String(expenses.length) },
          ...(custody.notes ? [{ label: isAr ? 'ملاحظات' : 'Notes', value: custody.notes }] : []),
        ],
      },
    ],
  };
}

export function buildPartnerAccountBrief(
  state: ProjectState,
  role: 'subcontractor' | 'supplier',
  name: string,
  lang: Language
): QuickBriefData {
  const isAr = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';

  if (role === 'subcontractor') {
    const pms = state.progressMeasurements.filter((pm) => pm.subcontractorName === name);
    const payments = (state.subcontractorPayments ?? []).filter(
      (p) => p.subcontractorName === name
    );
    const assignedBoqCount = state.boqItems.filter((b) =>
      b.laborSplits && b.laborSplits.length > 0
        ? b.laborSplits.some((sp) => sp.subcontractorName.trim() === name)
        : b.laborSubcontractorName.trim() === name
    ).length;

    const totalEarnedInclVat = round2(
      pms.reduce((s, pm) => s + getMeasurementPayable(state, pm).incl, 0)
    );
    const totalPaidInclVat = round2(payments.reduce((s, p) => s + p.amountInclVat, 0));
    const remaining = round2(totalEarnedInclVat - totalPaidInclVat);
    const remTone: BriefValueTone =
      remaining < -0.01 ? 'red' : remaining > 0.01 ? 'violet' : 'emerald';

    return {
      title: name,
      projectName: projectHeaderName(state, lang),
      asOfDate: todayLocal(),
      kpis: [
        {
          label: isAr ? 'إجمالي المستحق' : 'Total Earned',
          value: formatCurrency(totalEarnedInclVat, currency),
        },
        {
          label: isAr ? 'المدفوع' : 'Paid',
          value: formatCurrency(totalPaidInclVat, currency),
          tone: 'emerald',
        },
        {
          label: isAr ? 'المتبقي' : 'Remaining',
          value: formatCurrency(remaining, currency),
          tone: remTone,
        },
      ],
      sections: [
        {
          title: isAr ? 'ملخص حساب المقاول' : 'Contractor Account Summary',
          rows: [
            { label: isAr ? 'عدد البنود المسندة' : 'Assigned Items', value: String(assignedBoqCount) },
            { label: isAr ? 'عدد قياسات الإنجاز' : 'Progress Logs', value: String(pms.length) },
            { label: isAr ? 'عدد الدفعات' : 'Payments', value: String(payments.length) },
          ],
        },
      ],
    };
  }

  const deliveries = computeSupplyMetrics(state).filter((m) => m.delivery.supplierName === name);
  const rentals = computeEquipmentRentalMetrics(state).filter(
    (r) => r.rental.lessorName === name
  );
  const totalBilledInclVat = round2(
    deliveries.reduce((s, d) => s + d.totalInclVat, 0) +
      rentals.reduce((s, r) => s + r.totalInclVat, 0)
  );
  const totalPaidInclVat = round2(
    deliveries.reduce((s, d) => s + d.paidAmountInclVat, 0) +
      rentals.reduce((s, r) => s + r.paidAmountInclVat, 0)
  );
  const remaining = round2(totalBilledInclVat - totalPaidInclVat);
  const openInvoicesCount =
    deliveries.filter((d) => d.remainingBalanceInclVat > 0.01).length +
    rentals.filter((r) => r.remainingBalanceInclVat > 0.01).length;
  const remTone: BriefValueTone =
    remaining > 0.01 ? 'violet' : remaining < -0.01 ? 'red' : 'emerald';

  return {
    title: name,
    projectName: projectHeaderName(state, lang),
    asOfDate: todayLocal(),
    kpis: [
      {
        label: isAr ? 'إجمالي التوريد والتأجير' : 'Total Billed',
        value: formatCurrency(totalBilledInclVat, currency),
      },
      {
        label: isAr ? 'المدفوع' : 'Paid',
        value: formatCurrency(totalPaidInclVat, currency),
        tone: 'emerald',
      },
      {
        label: isAr ? 'المتبقي' : 'Remaining',
        value: formatCurrency(remaining, currency),
        tone: remTone,
      },
    ],
    sections: [
      {
        title: isAr ? 'ملخص حساب المورد / المؤجّر' : 'Supplier / Lessor Summary',
        rows: [
          { label: isAr ? 'التوريدات' : 'Deliveries', value: String(deliveries.length) },
          { label: isAr ? 'عقود المعدات' : 'Equipment Rentals', value: String(rentals.length) },
          {
            label: isAr ? 'فواتير غير مسددة بالكامل' : 'Open Invoices',
            value: String(openInvoicesCount),
          },
        ],
      },
    ],
  };
}
