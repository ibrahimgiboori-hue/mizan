import { describe, expect, it } from 'vitest';
import type { ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  computeSupplyMetrics,
  exclFromIncl,
  formatUnitPrice,
  getMeasurementPayable,
  inclUnitPrice,
  lineAmounts,
  splitInclusive,
} from '../utils/calculations';
import { computeClientCollectionsSummary } from '../utils/settlementLedger';

const VAT = 0.15;
const net = (incl: number) => exclFromIncl(incl, VAT);

const project = (): ProjectState => ({
  projectInfo: {
    quotationRef: 'Q', projectNameAr: '', projectNameEn: '', clientName: '', location: '',
    projectMode: 'Supply & Install', currency: 'SAR', vatRate: VAT, siteSupervisor: '', startDate: '2026-01-01',
  },
  boqItems: [
    {
      id: 'b1', itemCode: '1', descriptionAr: '', descriptionEn: '', scopeType: 'Supply & Install', unit: 'm2',
      contractQty: 3, sellRateExclVat: net(50), laborSubcontractorName: 'A', laborUnitRate: net(20),
      primarySupplierName: 'S', pettyCashUnitAllowance: 0,
    },
  ],
  materialRecipes: [{ id: 'm1', boqItemId: 'b1', materialName: 'x', unit: 'kg', qtyPerBoqUnit: 1, approvedUnitPriceExclVat: net(10) }],
  supplyDeliveries: [
    {
      id: 'd1', date: '2026-01-02', boqItemId: 'b1', materialId: 'm1', deliveredQty: 3, actualUnitPriceExclVat: net(10),
      supplierName: 'S', isAlternativeSupplier: false, paymentMethod: 'Single Payment', payments: [], notes: '',
    },
  ],
  progressMeasurements: [{ id: 'p1', date: '2026-01-03', boqItemId: 'b1', phaseName: 'مستخلص 1', subcontractorName: 'A', newlyExecutedQty: 3, notes: '' }],
  pettyCashCustodies: [],
  pettyCashExpenses: [],
  partners: [],
});

describe('prices are VAT-inclusive from start to finish', () => {
  it('a line total incl. VAT is exactly qty × inclusive price, and net + VAT add up to it', () => {
    const a = lineAmounts(3, net(50), VAT);
    expect(a.incl).toBe(150);
    expect(a.excl).toBe(130.43);
    expect(a.vat).toBe(19.57);
    expect(round(a.excl + a.vat)).toBe(a.incl);
    expect(splitInclusive(115, VAT)).toEqual({ excl: 100, vat: 15, incl: 115 });
  });

  it('the inclusive price typed comes back unchanged', () => {
    for (const p of [115, 50, 3.45, 86.25, 1234.56]) {
      expect(inclUnitPrice(net(p), VAT)).toBe(p);
    }
    expect(formatUnitPrice(net(50), VAT)).toBe('50.00');
    // An old net price whose inclusive price needs more decimals shows them
    expect(formatUnitPrice(2.85, VAT)).toBe('3.2775');
  });

  it('owner value, contractor dues, supplier invoices and the certificate all equal qty × inclusive price', () => {
    const s = project();
    const m = computeAllBoqMetrics(s)[0];
    expect(m.totalSellInclVat).toBe(150);
    expect(m.totalSellExclVat).toBe(130.43);
    expect(getMeasurementPayable(s, s.progressMeasurements[0]).incl).toBe(60);
    expect(computeSupplyMetrics(s)[0].totalInclVat).toBe(30);
    const cert = computeClientCollectionsSummary(s).phases[0];
    expect(cert.grossInclVat).toBe(150);
    expect(cert.grossExclVat).toBe(130.43);
    // Direct cost incl. VAT: materials 30 + labor 60
    expect(m.totalDirectCostInclVat).toBe(90);
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}
