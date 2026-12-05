import { describe, expect, it } from 'vitest';
import type { ProcurementRequest, ProjectState, SupplyDelivery } from '../types';
import {
  computeProcurementPositions,
  openOrderLines,
  procurementPosition,
  revisionChanges,
  suggestedRequestQty,
} from '../utils/procurement';
import {
  buildCustodySettlementDocument,
  buildProcurementRequestDocument,
  buildSupplyOrderDocument,
} from '../utils/procurementDocs';
import { generateSerial } from '../utils/serials';

const base = (): ProjectState => ({
  projectInfo: {
    quotationRef: 'Q', projectNameAr: 'مشروع', projectNameEn: 'P', clientName: '', location: 'الرياض',
    projectMode: 'Supply & Install', currency: 'SAR', vatRate: 0.15, siteSupervisor: '', startDate: '2026-01-01',
  },
  boqItems: [
    {
      id: 'b1', itemCode: '1', descriptionAr: 'بلك', descriptionEn: '', scopeType: 'Supply & Install', unit: 'm2',
      contractQty: 100, sellRateExclVat: 100, laborSubcontractorName: '', laborUnitRate: 10, primarySupplierName: '',
      pettyCashUnitAllowance: 0,
    },
  ],
  materialRecipes: [
    { id: 'm1', boqItemId: 'b1', materialName: 'بلك 20', unit: 'حبة', qtyPerBoqUnit: 10, approvedUnitPriceExclVat: 3 },
    { id: 'm2', boqItemId: 'b1', materialName: 'أسمنت', unit: 'كيس', qtyPerBoqUnit: 0.5, approvedUnitPriceExclVat: 15 },
  ],
  supplyDeliveries: [],
  progressMeasurements: [],
  pettyCashCustodies: [],
  pettyCashExpenses: [],
  partners: [],
});

const request = (): ProcurementRequest => ({
  id: 'r1',
  requestNo: 'RFQ-2026-0105-0001',
  date: '2026-01-05',
  revision: 0,
  lines: [
    { id: 'l1', boqItemId: 'b1', materialId: 'm1', qty: 1000, specs: 'مصمت' },
    { id: 'l2', boqItemId: 'b1', materialId: 'm2', qty: 50, specs: '' },
  ],
  withPrices: false,
  notes: '',
  history: [],
  sentTo: [],
});

const receipt = (lineId: string, materialId: string, qty: number, rejected = 0, price = 3): SupplyDelivery => ({
  id: `d-${lineId}-${qty}-${rejected}`,
  date: '2026-01-10',
  boqItemId: 'b1',
  materialId,
  deliveredQty: qty,
  actualUnitPriceExclVat: price,
  supplierName: 'مورد أ',
  isAlternativeSupplier: false,
  paymentMethod: 'Single Payment',
  payments: [],
  notes: '',
  orderId: 'r1',
  orderLineId: lineId,
  rejectedQty: rejected || undefined,
});

describe('request → order → receipts', () => {
  it('a request stays a quotation until it is awarded to one supplier', () => {
    const s = base();
    s.procurementRequests = [request()];
    expect(procurementPosition(s, s.procurementRequests[0]).stage).toBe('rfq');
    expect(openOrderLines(s)).toHaveLength(0);
  });

  it('tracks partial receipt and rejected quantities awaiting replacement', () => {
    const s = base();
    const r = request();
    r.order = {
      orderNo: 'PO-2026-0107-0001', date: '2026-01-07', supplierName: 'مورد أ', terms: '',
      lines: [
        { ...r.lines[0], qty: 900, unitPriceExclVat: 2.8 },
        { ...r.lines[1], unitPriceExclVat: 14 },
      ],
    };
    s.procurementRequests = [r];
    expect(procurementPosition(s, r).stage).toBe('ordered');

    // 600 accepted, 40 broken rejected
    s.supplyDeliveries = [receipt('l1', 'm1', 600, 40, 2.8)];
    let p = procurementPosition(s, r);
    expect(p.stage).toBe('partial');
    const block = p.lines.find((l) => l.line.id === 'l1')!;
    expect(block.acceptedQty).toBe(600);
    expect(block.rejectedQty).toBe(40);
    expect(block.remainingQty).toBe(300);
    expect(block.awaitingReplacementQty).toBe(40);
    expect(openOrderLines(s, 'm1')[0].line.remainingQty).toBe(300);

    // Replacement and the rest arrive; cement arrives in full
    s.supplyDeliveries.push(receipt('l1', 'm1', 300, 0, 2.8), receipt('l2', 'm2', 50, 0, 14));
    p = procurementPosition(s, r);
    expect(p.stage).toBe('received');
    expect(p.awaitingReplacementQty).toBe(0);
    expect(openOrderLines(s)).toHaveLength(0);
    // Order value and accepted value (incl. VAT)
    expect(p.valueInclVat).toBe(Math.round((900 * 2.8 + 50 * 14) * 1.15 * 100) / 100);
    expect(p.acceptedValueInclVat).toBe(p.valueInclVat);
  });

  it('closing an order short stops expecting the rest', () => {
    const s = base();
    const r = request();
    r.order = { orderNo: 'PO-1', date: '2026-01-07', supplierName: 'مورد أ', terms: '', lines: r.lines.map((l) => ({ ...l, unitPriceExclVat: 3 })) };
    s.procurementRequests = [r];
    s.supplyDeliveries = [receipt('l1', 'm1', 500)];
    r.order.closedDate = '2026-02-01';
    const p = procurementPosition(s, r);
    expect(p.stage).toBe('closed');
    expect(p.lines.every((l) => l.remainingQty === 0)).toBe(true);
    expect(computeProcurementPositions(s)[0].stage).toBe('closed');
  });

  it('suggests what is still needed: need − accepted − still on open orders', () => {
    const s = base();
    // need 1000 blocks (100 m2 × 10)
    expect(suggestedRequestQty(s, 'm1')).toBe(1000);
    const r = request();
    r.order = { orderNo: 'PO-1', date: '2026-01-07', supplierName: 'مورد أ', terms: '', lines: [{ ...r.lines[0], qty: 700, unitPriceExclVat: 3 }] };
    s.procurementRequests = [r];
    s.supplyDeliveries = [receipt('l1', 'm1', 200)];
    // 1000 − 200 accepted − 500 still expected
    expect(suggestedRequestQty(s, 'm1')).toBe(300);
  });

  it('a revision keeps the number and lists what changed', () => {
    const s = base();
    const r = request();
    const next = [{ ...r.lines[0], qty: 800, unitPriceExclVat: 2.9 }, r.lines[1]];
    const changes = revisionChanges(s, r.lines, next, 'ar');
    expect(changes.some((c) => c.includes('الكمية 1,000 ← 800'))).toBe(true);
    expect(changes.some((c) => c.includes('السعر'))).toBe(true);
    expect(revisionChanges(s, r.lines, r.lines, 'ar')).toHaveLength(0);
  });

  it('numbers requests and orders with their own prefixes', () => {
    expect(generateSerial('rfq', [], '2026-01-05')).toBe('RFQ-2026-0105-0001');
    expect(generateSerial('order', ['PO-2026-0107-0001'], '2026-01-07')).toBe('PO-2026-0107-0002');
  });
});

describe('procurement documents', () => {
  it('a request without prices leaves the price columns blank for the supplier', () => {
    const s = base();
    const doc = buildProcurementRequestDocument(s, 'ar', request(), 'مورد ب');
    expect(doc.title).toBe('طلب عرض سعر');
    expect(doc.refNumber).toBe('RFQ-2026-0105-0001');
    expect(doc.recipientName).toBe('مورد ب');
    expect(doc.tables[0].rows[0].price).toBe('');
    expect(doc.grandTotalValue).toBeUndefined();
    // Same request, other supplier: same number
    expect(buildProcurementRequestDocument(s, 'ar', request(), 'مورد ج').refNumber).toBe(doc.refNumber);
  });

  it('a request with prices shows them and the total', () => {
    const s = base();
    const r = request();
    r.withPrices = true;
    r.lines = r.lines.map((l) => ({ ...l, unitPriceExclVat: 2 }));
    r.revision = 2;
    const doc = buildProcurementRequestDocument(s, 'ar', r, 'مورد ب');
    expect(doc.subtitle).toContain('التعديل 2');
    expect(doc.grandTotalValue).toBe(Math.round(1050 * 2 * 1.15 * 100) / 100);
  });

  it('the supply order carries its number, the request number and the VAT-inclusive value', () => {
    const s = base();
    const r = request();
    r.order = { orderNo: 'PO-2026-0107-0001', date: '2026-01-07', supplierName: 'مورد أ', terms: 'الدفع عند الاستلام', lines: r.lines.map((l) => ({ ...l, unitPriceExclVat: 3 })) };
    const doc = buildSupplyOrderDocument(s, 'ar', r);
    expect(doc.title).toBe('أمر شراء');
    expect(doc.refNumber).toBe('PO-2026-0107-0001');
    expect(doc.subtitle).toContain('RFQ-2026-0105-0001');
    expect(doc.grandTotalValue).toBe(Math.round(1050 * 3 * 1.15 * 100) / 100);
    expect(doc.notes).toContain('تُرفض الكميات التالفة');
  });

  it('the custody settlement lists the expenses and what was returned', () => {
    const s = base();
    s.pettyCashCustodies = [
      {
        id: 'c1', custodyRef: 'CUS-1', date: '2026-01-02', supervisorName: 'سالم', issuedAmountInclVat: 1000,
        status: 'Settled', settledAmountInclVat: 230, carriedForwardAmountInclVat: 0, settlementDate: '2026-01-20',
        notes: '', returnedAmountInclVat: 770,
      },
    ];
    s.pettyCashExpenses = [
      { id: 'e1', custodyId: 'c1', date: '2026-01-05', description: 'نقل', category: 'Transport', receiptRef: 'R1', amountExclVat: 200, notes: '' },
    ];
    const doc = buildCustodySettlementDocument(s, 'ar', s.pettyCashCustodies[0]);
    expect(doc.title).toBe('محضر تصفية عهدة');
    expect(doc.tables[0].rows).toHaveLength(1);
    expect(doc.tables[0].totalsRow?.incl).toBe(230);
    expect(doc.grandTotalValue).toBe(770);
    expect(doc.grandTotalLabel).toBe('المُعاد للخزينة');
  });
});
