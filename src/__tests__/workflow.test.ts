import { describe, expect, it } from 'vitest';
import type { ProjectState } from '../types';
import { checkDeletion, checkStep, checkWorkflow, dateProblem, nextSetupStep } from '../utils/workflowRules';

const empty = (): ProjectState => ({
  projectInfo: {
    quotationRef: 'Q', projectNameAr: '', projectNameEn: '', clientName: '', location: '',
    projectMode: 'Supply & Install', currency: 'SAR', vatRate: 0.15, siteSupervisor: '', startDate: '2026-01-01',
    budgetPolicy: { minProfitPct: 25, maxTotalCostPct: 75, materialsCapPct: 35, laborCapPct: 30, equipmentCapPct: 5, pettyCashCapPct: 5, otherCapPct: 0, approvedAt: '2026-01-01' },
  },
  boqItems: [], materialRecipes: [], supplyDeliveries: [], progressMeasurements: [],
  pettyCashCustodies: [], pettyCashExpenses: [], subcontractorPayments: [], clientReceipts: [], partners: [],
});
const item = (scope: 'Supply & Install' | 'Labor Only' = 'Supply & Install', sub = '', supplier = '') => ({
  id: 'b1', itemCode: '1', descriptionAr: '', descriptionEn: '', scopeType: scope, unit: 'm2', contractQty: 100,
  sellRateExclVat: 100, laborSubcontractorName: sub, laborUnitRate: 20, primarySupplierName: supplier, pettyCashUnitAllowance: 0,
});

describe('workflow gates: one step back at a time', () => {
  it('a receipt points to the supply order, the order to the request, the request to the materials', () => {
    const s = empty();
    // Nothing exists: recording a receipt only mentions the step right before it
    const first = checkWorkflow(s, 'record_supply').missing!;
    expect(first.id).toBe('order');
    // Going to "order" reveals the step before it, and so on back
    expect(first.fix?.intent).toBe('new_request');
    expect(checkStep(s, 'order').missing?.id).toBe('materials');
    expect(checkStep(s, 'request').missing?.id).toBe('materials');
    expect(checkStep(s, 'materials').missing?.id).toBe('supply_item');
    expect(checkStep(s, 'supply_item').missing).toBeUndefined();

    s.boqItems = [item()];
    s.materialRecipes = [{ id: 'm1', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 1, approvedUnitPriceExclVat: 10 }];
    expect(checkWorkflow(s, 'create_request').missing).toBeUndefined();
    expect(checkWorkflow(s, 'record_supply').missing?.fix?.intent).toBe('new_request');

    const line = { id: 'l1', boqItemId: 'b1', materialId: 'm1', qty: 50, specs: '' };
    s.procurementRequests = [
      { id: 'r1', requestNo: 'RFQ-1', date: '2026-01-03', revision: 0, lines: [line], withPrices: false, notes: '', history: [], sentTo: [] },
    ];
    // A request under negotiation: the receipt asks for the order to be issued from it
    expect(checkWorkflow(s, 'record_supply').missing?.fix?.intent).toBe('open_orders');
    s.procurementRequests[0].order = { orderNo: 'PO-1', date: '2026-01-05', supplierName: 'S', lines: [{ ...line, unitPriceExclVat: 9 }], terms: '' };
    expect(checkWorkflow(s, 'record_supply').missing).toBeUndefined();

    // Everything ordered was accepted: the order is no longer open
    s.supplyDeliveries = [{ id: 'd', date: '2026-01-06', boqItemId: 'b1', materialId: 'm1', deliveredQty: 50, actualUnitPriceExclVat: 9, supplierName: 'S', isAlternativeSupplier: false, paymentMethod: 'Single Payment', payments: [], notes: '', orderId: 'r1', orderLineId: 'l1' }];
    expect(checkWorkflow(s, 'record_supply').missing?.id).toBe('order');
  });

  it('with a supplier but no materials, a request points to materials', () => {
    const s = empty();
    s.boqItems = [item('Supply & Install', '', 'S')];
    expect(checkWorkflow(s, 'create_request').missing?.id).toBe('materials');
  });

  it('a labor-only project says there is nothing to supply, with no action', () => {
    const s = empty();
    s.projectInfo.projectMode = 'Labor Only';
    s.boqItems = [item()];
    s.materialRecipes = [{ id: 'm1', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 1, approvedUnitPriceExclVat: 10 }];
    const step = checkWorkflow(s, 'add_material').missing!;
    expect(step.id).toBe('supply_item');
    expect(step.fix).toBeUndefined();
  });

  it('progress needs an assigned subcontractor; paying before progress may continue as an advance', () => {
    const s = empty();
    expect(checkWorkflow(s, 'log_progress').missing?.id).toBe('subcontractor');
    expect(checkStep(s, 'subcontractor').missing?.id).toBe('boq');
    s.boqItems = [item('Supply & Install', 'A')];
    expect(checkWorkflow(s, 'log_progress').missing).toBeUndefined();
    const pay = checkWorkflow(s, 'pay_contractor', { partnerName: 'A' });
    expect(pay.missing?.id).toBe('progress');
    expect(pay.continueLabelAr).toBeTruthy();
  });

  it('an expense points to the custody, and the custody to the supervisor', () => {
    const s = empty();
    expect(checkWorkflow(s, 'add_expense').missing?.id).toBe('custody');
    expect(checkStep(s, 'custody').missing?.id).toBe('supervisor');
    s.supervisors = [{ id: 'v', name: 'X', status: 'active', joinedDate: '2026-01-01' }];
    expect(checkStep(s, 'custody').missing).toBeUndefined();
  });

  it('the setup line shows only the earliest unfinished step', () => {
    const s = empty();
    expect(nextSetupStep(s)?.id).toBe('boq');
    s.boqItems = [item('Labor Only')];
    expect(nextSetupStep(s)?.id).toBe('subcontractor');
  });

  it('messages carry no step numbers', () => {
    const s = empty();
    for (const a of ['record_supply', 'log_progress', 'add_expense'] as const) {
      expect(checkWorkflow(s, a).missing!.missingAr).not.toMatch(/[0-9١-٩]\./);
    }
  });
});

describe('deletion order', () => {
  it('a BOQ item with deliveries and progress cannot be deleted', () => {
    const s = empty();
    s.boqItems = [item()];
    s.progressMeasurements = [{ id: 'p', date: '2026-01-02', boqItemId: 'b1', phaseName: 'P', subcontractorName: 'A', newlyExecutedQty: 1, notes: '' }];
    expect(checkDeletion(s, 'boq', 'b1').missing).toBeDefined();
    s.progressMeasurements = [];
    expect(checkDeletion(s, 'boq', 'b1').missing).toBeUndefined();
  });

  it('a paid delivery cannot be deleted before its payments', () => {
    const s = empty();
    s.supplyDeliveries = [{ id: 'd', date: '2026-01-02', boqItemId: 'b1', materialId: 'm1', deliveredQty: 1, actualUnitPriceExclVat: 1, supplierName: 'S', isAlternativeSupplier: false, paymentMethod: 'Single Payment', payments: [{ id: 'x', date: '2026-01-02', amountInclVat: 1, note: '' }], notes: '' }];
    expect(checkDeletion(s, 'delivery', 'd').missing).toBeDefined();
  });
});

describe('dates', () => {
  it('rejects future dates, dates before project start, and before the parent record', () => {
    const s = empty();
    expect(dateProblem(s, '2999-01-01', 'en')).toMatch(/future/);
    expect(dateProblem(s, '2025-12-31', 'en')).toMatch(/project start/);
    expect(dateProblem(s, '2026-01-05', 'en', { date: '2026-01-10', labelAr: '', labelEn: 'the custody' })).toMatch(/custody/);
    expect(dateProblem(s, '2026-01-05', 'en')).toBeNull();
  });
});

describe('completed projects', () => {
  it('a fully executed project still allows paying the contractor, but not logging more work', () => {
    const s = empty();
    s.boqItems = [item('Labor Only', 'A')];
    s.progressMeasurements = [{ id: 'p', date: '2026-02-01', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 100, notes: '' }];
    expect(checkWorkflow(s, 'pay_contractor', { partnerName: 'A' }).missing).toBeUndefined();
    expect(checkWorkflow(s, 'client_receipt').missing).toBeUndefined();
    expect(checkWorkflow(s, 'log_progress').missing?.missingEn).toBe('All items are fully executed.');
    expect(nextSetupStep(s)).toBeUndefined();
  });
});

describe('closing a project', () => {
  const finished = (): ProjectState => {
    const s = empty();
    s.boqItems = [item('Labor Only', 'A')];
    s.progressMeasurements = [{ id: 'p', date: '2026-01-05', boqItemId: 'b1', phaseName: 'P1', subcontractorName: 'A', newlyExecutedQty: 100, notes: '' }];
    s.subcontractorPayments = [{ id: 'sp', date: '2026-01-06', subcontractorName: 'A', amountInclVat: 2300, note: '' }];
    s.clientReceipts = [{ id: 'cr', date: '2026-01-07', amountInclVat: 11500, note: '' }];
    return s;
  };

  it('stops at an unpaid equipment rental', () => {
    const s = finished();
    s.equipmentRentals = [{ id: 'r', equipmentName: 'رافعة', lessorName: 'L', startDate: '2026-01-01', returnDate: '2026-01-10', rateType: 'daily', rateExclVat: 100, payments: [], notes: '' }];
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('مؤجّر');
  });

  it('stops at subcontractor dues that are still unpaid', () => {
    const s = finished();
    s.subcontractorPayments = [];
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('مقاول باطن');
  });

  it('stops when client receivables are still uncollected', () => {
    const s = finished();
    s.clientReceipts = [];
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('العميل');
  });

  it('stops when warranty retention has not been released', () => {
    const s = finished();
    s.projectInfo.contractTerms = {
      clientRetentionPct: 5,
      advanceReceivedInclVat: 0,
      advanceRecoveryPct: 0,
      subcontractorRetentionPct: 0,
      retentionReleased: false,
    };
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('الضمان');
  });

  it('stops when a supply order is still open or has rejected material awaiting replacement', () => {
    const s = finished();
    s.procurementRequests = [
      {
        id: 'pr1',
        requestNo: 'RFQ-1',
        date: '2026-01-02',
        revision: 1,
        withPrices: false,
        history: [],
        sentTo: [{ supplierName: 'S', date: '2026-01-02', revision: 1 }],
        lines: [{ id: 'l1', boqItemId: 'b1', materialId: 'm1', qty: 10, specs: '' }],
        notes: '',
        order: {
          orderNo: 'PO-1',
          date: '2026-01-03',
          supplierName: 'S',
          terms: '',
          lines: [{ id: 'ol1', boqItemId: 'b1', materialId: 'm1', qty: 10, specs: '', unitPriceExclVat: 10 }],
        },
      },
    ];
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('أمر توريد');
    s.supplyDeliveries = [
      {
        id: 'd1',
        date: '2026-01-04',
        boqItemId: 'b1',
        materialId: 'm1',
        deliveredQty: 8,
        rejectedQty: 2,
        actualUnitPriceExclVat: 10,
        supplierName: 'S',
        isAlternativeSupplier: false,
        paymentMethod: 'Single Payment',
        payments: [{ id: 'p1', date: '2026-01-04', amountInclVat: 92, note: '' }],
        notes: '',
        orderId: 'pr1',
        orderLineId: 'ol1',
      },
    ];
    expect(checkWorkflow(s, 'close_project').missing?.missingAr).toContain('مرفوضة');
  });

  it('closes when everything is settled', () => {
    expect(checkWorkflow(finished(), 'close_project').missing).toBeUndefined();
  });
});

describe('budget first', () => {
  const fresh = (): ProjectState => {
    const s = empty();
    s.projectInfo.budgetPolicy = { ...s.projectInfo.budgetPolicy!, approvedAt: undefined };
    s.boqItems = [item()];
    return s;
  };

  it('a new project asks for the budget before contractors, materials or supplies', () => {
    const s = fresh();
    for (const action of ['assign_partners', 'add_material'] as const) {
      expect(checkWorkflow(s, action).missing?.id).toBe('budget');
    }
    // Later actions point to their nearest step, which in turn points back to the budget
    expect(checkWorkflow(s, 'log_progress').missing?.id).toBe('subcontractor');
    expect(checkStep(s, 'subcontractor').missing?.id).toBe('budget');
    expect(checkStep(s, 'materials').missing?.id).toBe('budget');
    expect(checkWorkflow(s, 'assign_partners').missing?.fix?.intent).toBe('open_budget');
    expect(nextSetupStep(s)?.id).toBe('budget');
  });

  it('approving the budget opens the next steps', () => {
    const s = fresh();
    s.projectInfo.budgetPolicy!.approvedAt = '2026-01-02';
    expect(checkWorkflow(s, 'assign_partners').missing).toBeUndefined();
    expect(checkWorkflow(s, 'add_material').missing).toBeUndefined();
  });

  it('a project priced before this rule keeps working', () => {
    const s = fresh();
    s.boqItems = [item('Supply & Install', 'A')];
    expect(checkWorkflow(s, 'assign_partners').missing).toBeUndefined();
  });

  it('gates set_budget behind BOQ, and variation_order / rent_equipment behind budget', () => {
    const s = empty();
    s.projectInfo.budgetPolicy = { ...s.projectInfo.budgetPolicy!, approvedAt: undefined };
    expect(checkWorkflow(s, 'set_budget').missing?.id).toBe('boq');
    expect(checkWorkflow(s, 'variation_order').missing?.id).toBe('budget');
    expect(checkWorkflow(s, 'rent_equipment').missing?.id).toBe('budget');
    expect(checkWorkflow(s, 'client_receipt').missing?.id).toBe('progress');
    expect(checkWorkflow(s, 'client_receipt').continueLabelAr).toBeTruthy();

    s.boqItems = [item()];
    expect(checkWorkflow(s, 'set_budget').missing).toBeUndefined();
    expect(checkWorkflow(s, 'variation_order').missing?.id).toBe('budget');
    expect(checkWorkflow(s, 'rent_equipment').missing?.id).toBe('budget');

    s.projectInfo.budgetPolicy!.approvedAt = '2026-01-02';
    expect(checkWorkflow(s, 'variation_order').missing).toBeUndefined();
    expect(checkWorkflow(s, 'rent_equipment').missing).toBeUndefined();
  });
});

