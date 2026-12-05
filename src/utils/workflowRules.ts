import { AlertActionTarget, ProjectState } from '../types';
import { todayLocal } from './date';
import { computeAllBoqMetrics, computeEquipmentRentalMetrics, computeSupplyMetrics, isBudgetApproved } from './calculations';
import { computeClientCollectionsSummary, computeContractorSettlementSummary } from './settlementLedger';
import { computeProcurementPositions, isOrderOpen } from './procurement';

/**
 * Natural order of work. Each action (and each step) knows only what must exist right before it.
 * When something is missing the user is told about the NEAREST missing step only; if that step
 * itself depends on an earlier one, they are told about that one when they try it — one step at a time.
 */
export type WorkflowStepId =
  | 'boq'
  | 'budget'
  | 'supply_item'
  | 'materials'
  | 'supplier'
  | 'request'
  | 'order'
  | 'subcontractor'
  | 'progress'
  | 'supervisor'
  | 'custody';

export type WorkflowAction =
  | 'set_budget'
  | 'variation_order'
  | 'assign_partners'
  | 'add_material'
  | 'create_request'
  | 'record_supply'
  | 'rent_equipment'
  | 'log_progress'
  | 'pay_contractor'
  | 'client_receipt'
  | 'issue_custody'
  | 'add_expense'
  | 'close_project';

export interface WorkflowStepStatus {
  id: WorkflowStepId | 'check';
  done: boolean;
  /** What is missing, as one short sentence */
  missingAr: string;
  missingEn: string;
  /** Where to do it; undefined when nothing can be done in-app */
  fix?: AlertActionTarget;
}

export interface WorkflowGateResult {
  /** The single step to show (undefined → the action may proceed) */
  missing?: WorkflowStepStatus;
  /** The user may continue anyway (e.g. an advance payment) */
  continueLabelAr?: string;
  continueLabelEn?: string;
}

/** Ordered prerequisites, earliest first. The nearest missing one (last in list) is reported. */
const ACTION_PREREQS: Record<Exclude<WorkflowAction, 'close_project'>, WorkflowStepId[]> = {
  set_budget: ['boq'],
  variation_order: ['boq', 'budget'],
  assign_partners: ['boq', 'budget'],
  add_material: ['supply_item', 'budget'],
  create_request: ['supply_item', 'budget', 'materials'],
  record_supply: ['supply_item', 'budget', 'materials', 'order'],
  rent_equipment: ['boq', 'budget'],
  log_progress: ['boq', 'budget', 'subcontractor'],
  pay_contractor: ['boq', 'subcontractor', 'progress'],
  client_receipt: ['boq', 'progress'],
  // The custody form names (or adds) the supervisor itself
  issue_custody: [],
  add_expense: ['custody'],
};

/** What each step itself needs before it can be done. */
const STEP_PREREQS: Record<WorkflowStepId, WorkflowStepId[]> = {
  boq: [],
  budget: ['boq'],
  supply_item: [],
  materials: ['supply_item', 'budget'],
  supplier: ['supply_item', 'budget', 'materials'],
  request: ['supply_item', 'budget', 'materials'],
  // With no request under negotiation the order step itself leads to a new request
  order: ['supply_item', 'budget', 'materials'],
  subcontractor: ['boq', 'budget'],
  progress: ['boq', 'budget', 'subcontractor'],
  supervisor: [],
  custody: [],
};

/**
 * Contractors, materials and supplies come after the budget is approved. Projects that were already
 * priced before this rule keep working without asking for it.
 */
export function isBudgetReady(state: ProjectState): boolean {
  if (isBudgetApproved(state)) return true;
  return (
    state.materialRecipes.length > 0 ||
    state.progressMeasurements.length > 0 ||
    state.boqItems.some((b) => Boolean(b.laborSubcontractorName?.trim()) || (b.laborSplits?.length ?? 0) > 0)
  );
}

const isLaborOnlyItem = (state: ProjectState, scope: string) =>
  state.projectInfo.projectMode === 'Labor Only' || scope === 'Labor Only';

const hasSubcontractor = (b: ProjectState['boqItems'][number]) =>
  Boolean(b.laborSubcontractorName?.trim()) || (b.laborSplits?.length ?? 0) > 0;

export function evaluateStep(
  state: ProjectState,
  id: WorkflowStepId,
  opts: { partnerName?: string } = {}
): WorkflowStepStatus {
  const supplyItems = state.boqItems.filter((b) => !isLaborOnlyItem(state, b.scopeType));
  const withMaterials = supplyItems.filter((b) => state.materialRecipes.some((m) => m.boqItemId === b.id));

  switch (id) {
    case 'boq':
      return {
        id,
        done: state.boqItems.length > 0,
        missingAr: 'لا توجد بنود في جدول الكميات.',
        missingEn: 'There are no BOQ items yet.',
        fix: { tab: 'boq', intent: 'add_boq', actionLabelAr: 'إضافة بند', actionLabelEn: 'Add item' },
      };

    case 'budget':
      return {
        id,
        done: isBudgetReady(state),
        missingAr: 'لم تُعتمد ميزانية المشروع بعد.',
        missingEn: 'The project budget is not approved yet.',
        fix: { tab: 'overview', intent: 'open_budget', actionLabelAr: 'ضبط ميزانية المشروع', actionLabelEn: 'Set the budget' },
      };

    case 'supply_item': {
      if (state.projectInfo.projectMode === 'Labor Only') {
        return {
          id,
          done: false,
          missingAr: 'المشروع «مصنعية فقط» ولا يتضمن توريد مواد.',
          missingEn: 'This is a Labor Only project; it has no materials to supply.',
        };
      }
      return {
        id,
        done: supplyItems.length > 0,
        missingAr: 'لا يوجد بند طبيعته «توريد وتركيب».',
        missingEn: 'There is no "Supply & Install" item.',
        fix: state.boqItems[0]
          ? { tab: 'boq', intent: 'edit_boq', boqItemId: state.boqItems[0].id, actionLabelAr: 'تعديل نوع البند', actionLabelEn: 'Edit item scope' }
          : { tab: 'boq', intent: 'add_boq', actionLabelAr: 'إضافة بند', actionLabelEn: 'Add item' },
      };
    }

    case 'materials': {
      const target = supplyItems.find((b) => !withMaterials.includes(b)) ?? supplyItems[0];
      return {
        id,
        done: withMaterials.length > 0,
        missingAr: target ? `البند ${target.itemCode} بدون مواد.` : 'لا توجد مواد للبنود.',
        missingEn: target ? `Item ${target.itemCode} has no materials.` : 'No item has materials.',
        fix: { tab: 'boq', intent: 'add_material', boqItemId: target?.id, actionLabelAr: 'إضافة مواد', actionLabelEn: 'Add materials' },
      };
    }

    case 'supplier': {
      const covered = (b: ProjectState['boqItems'][number]) =>
        Boolean(b.primarySupplierName?.trim()) ||
        state.materialRecipes.some((m) => m.boqItemId === b.id && m.assignedSupplierName?.trim());
      const target = withMaterials.find((b) => !covered(b)) ?? withMaterials[0];
      return {
        id,
        // With materials defined, one of those items needs a supplier; before that, any supply item counts.
        done: withMaterials.length > 0 ? withMaterials.some(covered) : supplyItems.some(covered),
        missingAr: target ? `مواد البند ${target.itemCode} بدون مورد.` : 'لا يوجد مورد للمواد.',
        missingEn: target ? `Item ${target.itemCode} has no supplier.` : 'No supplier is assigned.',
        fix: { tab: 'boq', intent: 'assign_boq', boqItemId: target?.id, actionLabelAr: 'إسناد مورد', actionLabelEn: 'Assign supplier' },
      };
    }

    case 'request': {
      const active = (state.procurementRequests ?? []).filter((r) => !r.cancelledDate || r.order);
      return {
        id,
        // Projects that recorded supplies before requests existed keep working.
        done: active.length > 0 || state.supplyDeliveries.length > 0,
        missingAr: 'لا يوجد طلب عرض سعر للمواد.',
        missingEn: 'There is no request for quotation yet.',
        fix: { tab: 'supply', intent: 'new_request', actionLabelAr: 'طلب عرض سعر جديد', actionLabelEn: 'New request for quotation' },
      };
    }

    case 'order': {
      const positions = computeProcurementPositions(state);
      const pendingRfq = positions.some((p) => p.stage === 'rfq');
      return {
        id,
        done: positions.some(isOrderOpen),
        missingAr: pendingRfq
          ? 'لا يوجد أمر شراء مفتوح. اعتمد أحد طلبات عرض السعر وأصدر أمر الشراء.'
          : 'لا يوجد أمر شراء مفتوح.',
        missingEn: pendingRfq
          ? 'There is no open purchase order. Award one of the requests as a purchase order.'
          : 'There is no open purchase order.',
        fix: pendingRfq
          ? { tab: 'supply', intent: 'open_orders', actionLabelAr: 'إصدار أمر شراء', actionLabelEn: 'Issue purchase order' }
          : { tab: 'supply', intent: 'new_request', actionLabelAr: 'طلب عرض سعر جديد', actionLabelEn: 'New request for quotation' },
      };
    }

    case 'subcontractor': {
      const open = computeAllBoqMetrics(state)
        .filter((m) => m.remainingQty > 0.001)
        .map((m) => m.boqItem);
      const target = open.find((b) => !hasSubcontractor(b)) ?? open[0];
      // Everything executed: nothing left to assign. Payments and the setup card must not be
      // blocked by this (only logging *new* progress is — see checkWorkflow).
      if (state.boqItems.length > 0 && open.length === 0) {
        return {
          id,
          done: state.boqItems.some(hasSubcontractor) || state.progressMeasurements.length > 0,
          missingAr: 'لا يوجد مقاول مصنعية.',
          missingEn: 'No subcontractor is assigned.',
        };
      }
      return {
        id,
        done: open.some(hasSubcontractor),
        missingAr: target ? `البند ${target.itemCode} بدون مقاول مصنعية.` : 'لا يوجد مقاول مصنعية.',
        missingEn: target ? `Item ${target.itemCode} has no subcontractor.` : 'No subcontractor is assigned.',
        fix: { tab: 'boq', intent: 'assign_boq', boqItemId: target?.id, actionLabelAr: 'إسناد مقاول', actionLabelEn: 'Assign subcontractor' },
      };
    }

    case 'progress': {
      const name = opts.partnerName?.trim();
      return {
        id,
        done: name
          ? state.progressMeasurements.some((p) => p.subcontractorName.trim() === name)
          : state.progressMeasurements.length > 0,
        missingAr: name ? `لا يوجد إنجاز مسجل للمقاول ${name}.` : 'لا يوجد إنجاز مسجل.',
        missingEn: name ? `No work is logged for ${name}.` : 'No work is logged yet.',
        fix: { tab: 'progress', intent: 'log_progress', actionLabelAr: 'تسجيل إنجاز', actionLabelEn: 'Log progress' },
      };
    }

    case 'supervisor': {
      const active = (state.supervisors ?? []).filter((s) => s.status === 'active').length;
      return {
        id,
        done: active > 0 || (!(state.supervisors ?? []).length && Boolean(state.projectInfo.siteSupervisor.trim())),
        missingAr: 'لا يوجد مشرف موقع نشط.',
        missingEn: 'There is no active site supervisor.',
        fix: { tab: 'pettyCash', intent: 'manage_supervisors', actionLabelAr: 'إضافة مشرف', actionLabelEn: 'Add supervisor' },
      };
    }

    case 'custody':
      return {
        id,
        done: state.pettyCashCustodies.some((c) => c.status === 'Active'),
        missingAr: 'لا توجد عهدة مفتوحة.',
        missingEn: 'There is no active custody.',
        fix: { tab: 'pettyCash', intent: 'issue_custody', actionLabelAr: 'إصدار عهدة', actionLabelEn: 'Issue custody' },
      };
  }
}

/** Nearest missing step among `chain` (checked from the action backwards). */
function nearestMissing(
  state: ProjectState,
  chain: WorkflowStepId[],
  opts: { partnerName?: string }
): WorkflowStepStatus | undefined {
  for (let i = chain.length - 1; i >= 0; i--) {
    const s = evaluateStep(state, chain[i], opts);
    if (!s.done) return s;
  }
  return undefined;
}

/** First unfinished item before closing (one at a time). */
function nextCloseCheck(state: ProjectState): WorkflowStepStatus | undefined {
  const unfinished = computeAllBoqMetrics(state).filter((m) => m.remainingQty > 0.001).length;
  const positions = computeProcurementPositions(state);
  const openOrders = positions.filter(isOrderOpen).length;
  const pendingReplacements = positions.reduce(
    (s, p) => s + p.lines.filter((l) => l.awaitingReplacementQty > 0.001).length,
    0
  );
  const activeRentals = computeEquipmentRentalMetrics(state).filter((r) => r.isActive).length;
  const openCustodies = state.pettyCashCustodies.filter((c) => c.status !== 'Settled').length;
  const unpaid =
    computeSupplyMetrics(state).filter((s) => s.remainingBalanceInclVat > 0.01).length +
    computeEquipmentRentalMetrics(state).filter((r) => r.remainingBalanceInclVat > 0.01).length;
  const contractorNames = [...new Set(state.progressMeasurements.map((p) => p.subcontractorName.trim()).filter(Boolean))];
  const contractorSummaries = contractorNames.map((n) => computeContractorSettlementSummary(state, n));
  const contractorsDue = contractorSummaries.filter((s) => s.netBalanceInclVat > 0.01).length;
  const client = computeClientCollectionsSummary(state);
  const terms = state.projectInfo.contractTerms;
  const hasHeldRetention =
    !terms?.retentionReleased &&
    (client.totalRetentionInclVat > 0.01 ||
      contractorSummaries.some((s) => s.totalRetentionInclVat > 0.01));
  const checks: WorkflowStepStatus[] = [
    {
      id: 'check',
      done: unfinished === 0,
      missingAr: `يوجد ${unfinished} بند لم يكتمل تنفيذه.`,
      missingEn: `${unfinished} item(s) are not fully executed.`,
      fix: { tab: 'progress', intent: 'log_progress', actionLabelAr: 'الإنجاز', actionLabelEn: 'Progress' },
    },
    {
      id: 'check',
      done: pendingReplacements === 0,
      missingAr: `يوجد ${pendingReplacements} مادة مرفوضة لم يُورَّد بديلها بعد.`,
      missingEn: `${pendingReplacements} rejected material line(s) are still awaiting replacement.`,
      fix: { tab: 'supply', intent: 'open_orders', actionLabelAr: 'أوامر الشراء', actionLabelEn: 'Purchase orders' },
    },
    {
      id: 'check',
      done: openOrders === 0,
      missingAr: `يوجد ${openOrders} أمر شراء مفتوح لم يُغلق.`,
      missingEn: `${openOrders} purchase order(s) are still open.`,
      fix: { tab: 'supply', intent: 'open_orders', actionLabelAr: 'أوامر الشراء', actionLabelEn: 'Purchase orders' },
    },
    {
      id: 'check',
      done: activeRentals === 0,
      missingAr: `يوجد ${activeRentals} معدة مستأجرة لم تُرجع.`,
      missingEn: `${activeRentals} rented item(s) are not returned.`,
      fix: { tab: 'supply', intent: 'inspect_supply', actionLabelAr: 'المعدات', actionLabelEn: 'Equipment' },
    },
    {
      id: 'check',
      done: openCustodies === 0,
      missingAr: `يوجد ${openCustodies} عهدة غير مصفّاة.`,
      missingEn: `${openCustodies} custody(ies) are not settled.`,
      fix: { tab: 'pettyCash', intent: 'petty_cash_manage', actionLabelAr: 'العهد', actionLabelEn: 'Custodies' },
    },
    {
      id: 'check',
      done: unpaid === 0,
      missingAr: `يوجد ${unpaid} فاتورة مورد أو مؤجّر غير مسددة.`,
      missingEn: `${unpaid} supplier or lessor invoice(s) are unpaid.`,
      fix: { tab: 'accounts', intent: 'pay_supplier', partnerType: 'suppliers', actionLabelAr: 'الحسابات', actionLabelEn: 'Accounts' },
    },
    {
      id: 'check',
      done: contractorsDue === 0,
      missingAr: `يوجد ${contractorsDue} مقاول باطن له مستحقات غير مسددة (بخلاف محتجزات الضمان).`,
      missingEn: `${contractorsDue} subcontractor(s) have unpaid dues (excluding retention).`,
      fix: { tab: 'accounts', intent: 'pay_contractor', partnerType: 'subcontractors', actionLabelAr: 'الحسابات', actionLabelEn: 'Accounts' },
    },
    {
      id: 'check',
      done: !hasHeldRetention,
      missingAr: 'محتجزات الضمان لم يُفرج عنها بعد — فعّل الإفراج عن الضمان من شروط التعاقد.',
      missingEn: 'Warranty retention has not been released yet — release it in Contract Terms.',
      fix: { tab: 'overview', intent: 'open_tab', actionLabelAr: 'شروط التعاقد', actionLabelEn: 'Contract terms' },
    },
    {
      id: 'check',
      done: client.totalRemainingInclVat <= 0.01,
      missingAr: 'لا تزال هناك مستحقات غير محصّلة لدى العميل.',
      missingEn: 'There are still uncollected receivables from the client.',
      fix: { tab: 'accounts', intent: 'open_tab', actionLabelAr: 'التحصيلات', actionLabelEn: 'Collections' },
    },
  ];
  return checks.find((c) => !c.done);
}

export function checkWorkflow(
  state: ProjectState,
  action: WorkflowAction,
  opts: { partnerName?: string } = {}
): WorkflowGateResult {
  if (action === 'close_project') {
    const missing = nextCloseCheck(state);
    return missing ? { missing, continueLabelAr: 'إغلاق رغم ذلك', continueLabelEn: 'Close anyway' } : {};
  }
  if (action === 'log_progress' && state.boqItems.length > 0) {
    const open = computeAllBoqMetrics(state).filter((m) => m.remainingQty > 0.001).length;
    if (open === 0) {
      return {
        missing: {
          id: 'check',
          done: false,
          missingAr: 'كل البنود منفذة بالكامل.',
          missingEn: 'All items are fully executed.',
        },
      };
    }
  }
  const missing = nearestMissing(state, ACTION_PREREQS[action], opts);
  if (!missing) return {};
  if (action === 'pay_contractor' && missing.id === 'progress') {
    return { missing, continueLabelAr: 'متابعة كدفعة مقدمة', continueLabelEn: 'Continue as advance' };
  }
  if (action === 'client_receipt' && missing.id === 'progress') {
    return { missing, continueLabelAr: 'متابعة رغم ذلك', continueLabelEn: 'Continue anyway' };
  }
  return { missing };
}

/** When the user goes to do `step`, check what that step itself needs first. */
export function checkStep(state: ProjectState, step: WorkflowStepId): WorkflowGateResult {
  const missing = nearestMissing(state, STEP_PREREQS[step], {});
  return missing ? { missing } : {};
}

/** Earliest unfinished setup step, shown on the Overview until setup is complete. */
export function nextSetupStep(state: ProjectState): WorkflowStepStatus | undefined {
  const hasSupplyItems = state.boqItems.some((b) => !isLaborOnlyItem(state, b.scopeType));
  const order: WorkflowStepId[] = hasSupplyItems
    ? ['boq', 'budget', 'materials', 'request', 'subcontractor', 'progress']
    : ['boq', 'budget', 'subcontractor', 'progress'];
  for (const id of order) {
    const s = evaluateStep(state, id);
    if (!s.done) return s;
  }
  return undefined;
}

export type DeletableKind = 'boq' | 'material' | 'delivery' | 'rental';

/**
 * The record that must be removed first (nearest dependent only). Financial history is removed
 * in reverse order — payments → deliveries → materials → item — never silently cascaded.
 */
export function checkDeletion(state: ProjectState, kind: DeletableKind, id: string): WorkflowGateResult {
  const deps: WorkflowStepStatus[] = [];
  if (kind === 'boq') {
    const deliveries = state.supplyDeliveries.filter((d) => d.boqItemId === id).length;
    const progress = state.progressMeasurements.filter((p) => p.boqItemId === id).length;
    const rentals = (state.equipmentRentals ?? []).filter((r) => r.boqItemId === id).length;
    deps.push({
      id: 'check',
      done: deliveries === 0,
      missingAr: `على البند ${deliveries} توريد. احذفها أولاً.`,
      missingEn: `The item has ${deliveries} deliveries. Delete them first.`,
      fix: { tab: 'supply', intent: 'inspect_supply', boqItemId: id, actionLabelAr: 'التوريدات', actionLabelEn: 'Deliveries' },
    });
    deps.push({
      id: 'check',
      done: progress === 0,
      missingAr: `على البند ${progress} قياس إنجاز. احذفها أولاً.`,
      missingEn: `The item has ${progress} progress entries. Delete them first.`,
      fix: { tab: 'progress', intent: 'log_progress', actionLabelAr: 'الإنجاز', actionLabelEn: 'Progress' },
    });
    const inRequests = (state.procurementRequests ?? []).filter((r) =>
      [...r.lines, ...(r.order?.lines ?? [])].some((l) => l.boqItemId === id)
    ).length;
    deps.push({
      id: 'check',
      done: inRequests === 0,
      missingAr: `مواد البند واردة في ${inRequests} طلب عرض سعر أو أمر شراء. احذفها منه أولاً.`,
      missingEn: `The item's materials are on ${inRequests} request(s) or order(s). Remove them there first.`,
      fix: { tab: 'supply', intent: 'open_orders', actionLabelAr: 'المشتريات', actionLabelEn: 'Requests & orders' },
    });
    deps.push({
      id: 'check',
      done: rentals === 0,
      missingAr: `مرتبط بالبند ${rentals} معدة مستأجرة. انقلها أو احذفها أولاً.`,
      missingEn: `${rentals} rental(s) are linked to the item. Move or delete them first.`,
      fix: { tab: 'supply', intent: 'inspect_supply', actionLabelAr: 'المعدات', actionLabelEn: 'Equipment' },
    });
  } else if (kind === 'material') {
    const mat = state.materialRecipes.find((m) => m.id === id);
    const n = state.supplyDeliveries.filter((d) => d.materialId === id).length;
    deps.push({
      id: 'check',
      done: n === 0,
      missingAr: `على هذه المادة ${n} توريد. احذفها أولاً.`,
      missingEn: `This material has ${n} deliveries. Delete them first.`,
      fix: { tab: 'supply', intent: 'inspect_supply', boqItemId: mat?.boqItemId, actionLabelAr: 'التوريدات', actionLabelEn: 'Deliveries' },
    });
    const inRequests = (state.procurementRequests ?? []).filter((r) =>
      [...r.lines, ...(r.order?.lines ?? [])].some((l) => l.materialId === id)
    ).length;
    deps.push({
      id: 'check',
      done: inRequests === 0,
      missingAr: `المادة واردة في ${inRequests} طلب عرض سعر أو أمر شراء. احذفها منه أولاً.`,
      missingEn: `The material is on ${inRequests} request(s) or order(s). Remove it there first.`,
      fix: { tab: 'supply', intent: 'open_orders', actionLabelAr: 'المشتريات', actionLabelEn: 'Requests & orders' },
    });
  } else if (kind === 'delivery') {
    const n = state.supplyDeliveries.find((x) => x.id === id)?.payments.length ?? 0;
    deps.push({
      id: 'check',
      done: n === 0,
      missingAr: `على هذا التوريد ${n} دفعة سداد. احذفها أولاً.`,
      missingEn: `This delivery has ${n} payment(s). Delete them first.`,
      fix: { tab: 'supply', intent: 'pay_supplier', deliveryId: id, actionLabelAr: 'الدفعات', actionLabelEn: 'Payments' },
    });
  } else {
    const n = (state.equipmentRentals ?? []).find((x) => x.id === id)?.payments.length ?? 0;
    deps.push({
      id: 'check',
      done: n === 0,
      missingAr: `على هذه المعدة ${n} دفعة إيجار. احذفها أولاً.`,
      missingEn: `This rental has ${n} payment(s). Delete them first.`,
    });
  }
  const missing = deps.find((d) => !d.done);
  return missing ? { missing } : {};
}

/**
 * Basic chronology of an entry: not in the future, not before the project started,
 * and not before the record it depends on (e.g. an expense before its custody was issued).
 */
export function dateProblem(
  state: ProjectState,
  date: string,
  lang: 'ar' | 'en',
  notBefore?: { date: string; labelAr: string; labelEn: string }
): string | null {
  const ar = lang === 'ar';
  if (!date) return ar ? 'أدخل التاريخ.' : 'Enter the date.';
  if (date > todayLocal()) return ar ? 'لا يمكن تسجيل حركة بتاريخ مستقبلي.' : 'The date cannot be in the future.';
  const start = state.projectInfo.startDate?.trim();
  if (start && date < start) {
    return ar ? `التاريخ قبل بداية المشروع (${start}).` : `The date is before the project start (${start}).`;
  }
  if (notBefore?.date && date < notBefore.date) {
    return ar
      ? `التاريخ قبل ${notBefore.labelAr} (${notBefore.date}).`
      : `The date is before ${notBefore.labelEn} (${notBefore.date}).`;
  }
  return null;
}
