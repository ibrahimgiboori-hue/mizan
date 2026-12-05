import { ProcurementLine, ProcurementRequest, ProjectState } from '../types';
import { computeMaterialPositions, formatNumber, formatUnitPrice, lineAmounts, round2, VAT_RATE_DEFAULT } from './calculations';

/**
 * Request for quotation → purchase order → receipts.
 *  - rfq: still being priced / negotiated (same number, new date on each revision)
 *  - ordered: awarded to one supplier, nothing accepted yet
 *  - partial: part of the order accepted
 *  - received: everything ordered was accepted
 *  - closed: closed before full delivery
 *  - cancelled: request dropped before an order
 */
export type ProcurementStage = 'rfq' | 'ordered' | 'partial' | 'received' | 'closed' | 'cancelled';

export interface OrderLinePosition {
  line: ProcurementLine;
  materialName: string;
  unit: string;
  itemCode: string;
  orderedQty: number;
  acceptedQty: number;
  rejectedQty: number;
  remainingQty: number;
  /** Rejected quantity still waiting for the supplier's replacement */
  awaitingReplacementQty: number;
  receipts: number;
}

export interface ProcurementPosition {
  request: ProcurementRequest;
  stage: ProcurementStage;
  lines: OrderLinePosition[];
  /** Order value (or request value when priced), excl. / incl. VAT */
  valueExclVat: number;
  valueInclVat: number;
  acceptedValueInclVat: number;
  receivedPct: number;
  awaitingReplacementQty: number;
  hasPrices: boolean;
}

const EPS = 0.0005;

/** Net, VAT and inclusive value of priced lines (each line's inclusive total is exact). */
export function linesValue(lines: ProcurementLine[], vatRate: number): { excl: number; vat: number; incl: number } {
  const parts = lines.map((l) => lineAmounts(l.qty, l.unitPriceExclVat ?? 0, vatRate));
  const excl = round2(parts.reduce((s, a) => s + a.excl, 0));
  const incl = round2(parts.reduce((s, a) => s + a.incl, 0));
  return { excl, vat: round2(incl - excl), incl };
}

export const linesValueExcl = (lines: ProcurementLine[], vatRate = VAT_RATE_DEFAULT) => linesValue(lines, vatRate).excl;

export function linePosition(state: ProjectState, request: ProcurementRequest, line: ProcurementLine): OrderLinePosition {
  const mat = state.materialRecipes.find((m) => m.id === line.materialId);
  const boq = state.boqItems.find((b) => b.id === line.boqItemId);
  const receipts = state.supplyDeliveries.filter((d) => d.orderId === request.id && d.orderLineId === line.id);
  const acceptedQty = round2(receipts.reduce((s, d) => s + d.deliveredQty, 0));
  const rejectedQty = round2(receipts.reduce((s, d) => s + (d.rejectedQty ?? 0), 0));
  const remainingQty = request.order?.closedDate ? 0 : round2(Math.max(0, line.qty - acceptedQty));
  return {
    line,
    materialName: mat?.materialName ?? '—',
    unit: mat?.unit ?? '',
    itemCode: boq?.itemCode ?? '',
    orderedQty: line.qty,
    acceptedQty,
    rejectedQty,
    remainingQty,
    awaitingReplacementQty: round2(Math.min(rejectedQty, remainingQty)),
    receipts: receipts.length,
  };
}

export function procurementPosition(state: ProjectState, request: ProcurementRequest): ProcurementPosition {
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const order = request.order;
  const sourceLines = order ? order.lines : request.lines;
  const lines = sourceLines.map((l) => linePosition(state, request, l));
  const value = linesValue(sourceLines, vat);
  const acceptedIncl = round2(
    lines.reduce((s, p) => s + lineAmounts(p.acceptedQty, p.line.unitPriceExclVat ?? 0, vat).incl, 0)
  );
  const orderedQty = lines.reduce((s, p) => s + p.orderedQty, 0);
  const acceptedQty = lines.reduce((s, p) => s + Math.min(p.acceptedQty, p.orderedQty), 0);
  const receivedPct = orderedQty > 0 ? Math.min(100, (acceptedQty / orderedQty) * 100) : 0;
  const allReceived = order ? lines.every((p) => p.acceptedQty >= p.orderedQty - EPS) : false;
  const anyAccepted = lines.some((p) => p.acceptedQty > EPS || p.rejectedQty > EPS);

  let stage: ProcurementStage;
  if (request.cancelledDate && !order) stage = 'cancelled';
  else if (!order) stage = 'rfq';
  else if (allReceived) stage = 'received';
  else if (order.closedDate) stage = 'closed';
  else if (anyAccepted) stage = 'partial';
  else stage = 'ordered';

  return {
    request,
    stage,
    lines,
    valueExclVat: value.excl,
    valueInclVat: value.incl,
    acceptedValueInclVat: acceptedIncl,
    receivedPct,
    awaitingReplacementQty: round2(lines.reduce((s, p) => s + p.awaitingReplacementQty, 0)),
    hasPrices: sourceLines.some((l) => (l.unitPriceExclVat ?? 0) > 0),
  };
}

export function computeProcurementPositions(state: ProjectState): ProcurementPosition[] {
  const order: Record<ProcurementStage, number> = { partial: 0, ordered: 1, rfq: 2, received: 3, closed: 4, cancelled: 5 };
  return (state.procurementRequests ?? [])
    .map((r) => procurementPosition(state, r))
    .sort((a, b) => order[a.stage] - order[b.stage] || b.request.date.localeCompare(a.request.date));
}

export const isOrderOpen = (p: ProcurementPosition) => p.stage === 'ordered' || p.stage === 'partial';

/** Orders still expecting material, optionally for one material only. */
export function openOrderLines(state: ProjectState, materialId?: string) {
  const out: Array<{ position: ProcurementPosition; line: OrderLinePosition }> = [];
  for (const p of computeProcurementPositions(state)) {
    if (!isOrderOpen(p)) continue;
    for (const l of p.lines) {
      if (l.remainingQty <= EPS) continue;
      if (materialId && l.line.materialId !== materialId) continue;
      out.push({ position: p, line: l });
    }
  }
  return out;
}

/** Quantity still to request for a material: need − accepted − still expected on open orders. */
export function suggestedRequestQty(state: ProjectState, materialId: string): number {
  const pos = computeMaterialPositions(state).find((m) => m.material.id === materialId);
  if (!pos) return 0;
  const onOrder = openOrderLines(state, materialId).reduce((s, x) => s + x.line.remainingQty, 0);
  return round2(Math.max(0, pos.requiredQty - pos.deliveredQty - onOrder));
}

export function procurementRefs(state: ProjectState): string[] {
  return (state.procurementRequests ?? []).flatMap((r) => [r.requestNo, r.order?.orderNo]).filter(Boolean) as string[];
}

/** Short description of what changed between two revisions (quantities and prices). */
export function revisionChanges(
  state: ProjectState,
  before: ProcurementLine[],
  after: ProcurementLine[],
  lang: 'ar' | 'en'
): string[] {
  const ar = lang === 'ar';
  const name = (l: ProcurementLine) => state.materialRecipes.find((m) => m.id === l.materialId)?.materialName ?? '—';
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  // Prices are shown as the user typed them: VAT-inclusive, 2 decimals (4 only when needed)
  const price = (p: number) => (p > 0 ? formatUnitPrice(p, vat) : '—');
  const qty = (q: number) => formatNumber(q, Number.isInteger(q) ? 0 : 2);
  const out: string[] = [];
  for (const a of after) {
    const b = before.find((x) => x.materialId === a.materialId && x.boqItemId === a.boqItemId);
    if (!b) {
      out.push(ar ? `إضافة ${name(a)}` : `Added ${name(a)}`);
      continue;
    }
    if (Math.abs(b.qty - a.qty) > EPS) out.push(ar ? `${name(a)}: الكمية ${qty(b.qty)} ← ${qty(a.qty)}` : `${name(a)}: qty ${qty(b.qty)} → ${qty(a.qty)}`);
    const bp = b.unitPriceExclVat ?? 0;
    const ap = a.unitPriceExclVat ?? 0;
    if (Math.abs(bp - ap) > EPS) out.push(ar ? `${name(a)}: السعر ${price(bp)} ← ${price(ap)}` : `${name(a)}: price ${price(bp)} → ${price(ap)}`);
    if ((b.specs ?? '').trim() !== (a.specs ?? '').trim()) out.push(ar ? `${name(a)}: المواصفات` : `${name(a)}: specs`);
  }
  for (const b of before) {
    if (!after.some((x) => x.materialId === b.materialId && x.boqItemId === b.boqItemId)) {
      out.push(ar ? `حذف ${name(b)}` : `Removed ${name(b)}`);
    }
  }
  return out;
}
