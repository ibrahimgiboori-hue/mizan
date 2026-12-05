import React, { useMemo, useState } from 'react';
import { Language, PaymentInstallment, ProjectState, SupplyDelivery } from '../types';
import { formatCurrency, formatNumber, lineAmounts, round2, VAT_RATE_DEFAULT } from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { computeProcurementPositions, isOrderOpen, procurementPosition } from '../utils/procurement';
import { dateProblem } from '../utils/workflowRules';
import { FocusedEntryView, INPUT_CLS, LABEL_CLS } from './ui/ArchitecturalKit';
import { FieldError } from './ui/DataBits';
import { NumberInput } from './ui/NumberInput';

const fmtQty = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);

type LineDraft = { accepted: string; rejected: string };

/**
 * Goods receipt against a purchase order: every material still expected on the order in one table,
 * prefilled with what remains. One save records one receipt per material.
 */
export function OrderReceiptForm({
  lang,
  state,
  orderId,
  onChangeOrder,
  onAddDelivery,
  onBack,
  onDone,
}: {
  lang: Language;
  state: ProjectState;
  orderId: string;
  onChangeOrder: (orderId: string) => void;
  onAddDelivery: (d: SupplyDelivery) => void;
  onBack: () => void;
  /** Called after saving with a short summary */
  onDone: (summary: string, orderComplete: boolean) => void;
}) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const openOrders = useMemo(() => computeProcurementPositions(state).filter(isOrderOpen), [state]);
  const req = (state.procurementRequests ?? []).find((r) => r.id === orderId);
  const order = req?.order;
  const pos = req ? procurementPosition(state, req) : undefined;
  const expected = (pos?.lines ?? []).filter((l) => l.remainingQty > 0.0005 || l.awaitingReplacementQty > 0.0005);

  const [date, setDate] = useState(todayLocal());
  const [notes, setNotes] = useState('');
  const [paid, setPaid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>(() =>
    Object.fromEntries(expected.map((l) => [l.line.id, { accepted: l.remainingQty > 0 ? String(round2(l.remainingQty)) : '', rejected: '' }]))
  );
  const draftOf = (id: string): LineDraft => drafts[id] ?? { accepted: '', rejected: '' };
  const patch = (id: string, p: Partial<LineDraft>) => setDrafts((prev) => ({ ...prev, [id]: { ...draftOf(id), ...p } }));

  const valueOf = (lineId: string) => {
    const l = expected.find((x) => x.line.id === lineId);
    const q = Number(draftOf(lineId).accepted) || 0;
    return l && q > 0 ? lineAmounts(q, l.line.unitPriceExclVat ?? 0, vat).incl : 0;
  };
  const total = round2(expected.reduce((s, l) => s + valueOf(l.line.id), 0));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!req || !order || !pos) return;
    const rows = expected
      .map((l) => ({ l, acc: Number(draftOf(l.line.id).accepted) || 0, rej: Number(draftOf(l.line.id).rejected) || 0 }))
      .filter((r) => r.acc > 0 || r.rej > 0);
    if (rows.length === 0) {
      setError(L('أدخل الكمية المستلمة.', 'Enter the received quantity.'));
      return;
    }
    const over = rows.find((r) => r.acc > r.l.remainingQty + 0.0005);
    if (over) {
      setError(
        L(
          `الكمية المقبولة من ${over.l.materialName} أكبر من المتبقي (${fmtQty(over.l.remainingQty)} ${over.l.unit}).`,
          `Accepted ${over.l.materialName} exceeds what remains (${fmtQty(over.l.remainingQty)} ${over.l.unit}).`
        )
      );
      return;
    }
    const dErr = dateProblem(state, date, lang, { date: order.date, labelAr: 'تاريخ أمر الشراء', labelEn: 'the order date' });
    if (dErr) {
      setError(dErr);
      return;
    }
    let left = round2(Number(paid) || 0);
    if (left > total + 0.005) {
      setError(L('المبلغ المدفوع أكبر من قيمة الاستلام.', 'Paid amount exceeds the receipt value.'));
      return;
    }
    const stamp = Date.now();
    rows.forEach((r, i) => {
      const mat = state.materialRecipes.find((m) => m.id === r.l.line.materialId);
      const boq = state.boqItems.find((b) => b.id === r.l.line.boqItemId);
      const planned = mat?.assignedSupplierName || boq?.primarySupplierName || '';
      const value = r.acc > 0 ? lineAmounts(r.acc, r.l.line.unitPriceExclVat ?? 0, vat).incl : 0;
      const part = round2(Math.min(left, value));
      left = round2(left - part);
      const payments: PaymentInstallment[] =
        part > 0 ? [{ id: `pay-${stamp}-${i}`, date, amountInclVat: part, note: L('دفعة عند الاستلام', 'Paid on receipt') }] : [];
      onAddDelivery({
        id: `sup-${stamp}-${i}`,
        date,
        boqItemId: r.l.line.boqItemId,
        materialId: r.l.line.materialId,
        deliveredQty: round2(r.acc),
        actualUnitPriceExclVat: r.l.line.unitPriceExclVat ?? 0,
        supplierName: order.supplierName,
        isAlternativeSupplier: Boolean(planned) && planned !== order.supplierName,
        paymentMethod: 'Single Payment',
        payments,
        notes: notes.trim(),
        orderId: req.id,
        orderLineId: r.l.line.id,
        rejectedQty: r.rej > 0 ? round2(r.rej) : undefined,
      });
    });
    const complete = expected.every((l) => {
      const r = rows.find((x) => x.l.line.id === l.line.id);
      return (r?.acc ?? 0) >= l.remainingQty - 0.0005;
    });
    const rejected = rows.filter((r) => r.rej > 0);
    onDone(
      L(
        `تم تسجيل استلام ${rows.filter((r) => r.acc > 0).length} مادة على أمر الشراء ${order.orderNo} بقيمة ${formatCurrency(total, currency)}${
          rejected.length ? ` ورفض ${rejected.map((r) => `${fmtQty(r.rej)} ${r.l.unit} ${r.l.materialName}`).join('، ')} يستبدلها المورد` : ''
        }.`,
        `Received ${rows.filter((r) => r.acc > 0).length} material(s) on ${order.orderNo} worth ${formatCurrency(total, currency)}${
          rejected.length ? `; ${rejected.length} line(s) rejected for replacement` : ''
        }.`
      ),
      complete
    );
  };

  return (
    <FocusedEntryView
      lang={lang}
      title={L('تسجيل استلام', 'Record receipt')}
      subtitle={order ? `${order.orderNo} · ${order.supplierName}` : undefined}
      onBack={onBack}
    >
      <form onSubmit={submit} className="p-6 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>{L('أمر الشراء', 'Purchase order')}</label>
            <select value={orderId} onChange={(e) => onChangeOrder(e.target.value)} className={INPUT_CLS}>
              {openOrders.map((p) => (
                <option key={p.request.id} value={p.request.id}>
                  {p.request.order?.orderNo} — {p.request.order?.supplierName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>{L('تاريخ الاستلام', 'Receipt date')}</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2 px-2.5 text-start">{L('المادة', 'Material')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المتبقي', 'Remaining')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المقبولة', 'Accepted')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('المرفوضة', 'Rejected')}</th>
                <th className="py-2 px-2.5 text-end whitespace-nowrap">{L('القيمة', 'Value')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expected.map((l) => (
                <tr key={l.line.id}>
                  <td className="py-2 px-2.5">
                    <div className="font-medium text-slate-900">{l.materialName}</div>
                    <div className="text-[11px] text-slate-500">{l.itemCode}</div>
                  </td>
                  <td className="py-2 px-2.5 text-end font-mono-num whitespace-nowrap">
                    {fmtQty(l.remainingQty)} {l.unit}
                  </td>
                  <td className="py-2 px-2.5 w-28">
                    <NumberInput
                      aria-label={`${L('المقبولة', 'Accepted')} ${l.materialName}`}
                      value={draftOf(l.line.id).accepted}
                      onChange={(e) => patch(l.line.id, { accepted: e.target.value })}
                      className="w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md font-mono-num"
                    />
                  </td>
                  <td className="py-2 px-2.5 w-28">
                    <NumberInput
                      aria-label={`${L('المرفوضة', 'Rejected')} ${l.materialName}`}
                      value={draftOf(l.line.id).rejected}
                      onChange={(e) => patch(l.line.id, { rejected: e.target.value })}
                      className="w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md font-mono-num"
                    />
                  </td>
                  <td className="py-2 px-2.5 text-end font-mono-num text-xs whitespace-nowrap">
                    {valueOf(l.line.id) > 0 ? formatNumber(valueOf(l.line.id)) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>{L('رقم سند الاستلام', 'Delivery note no.')}</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>{L('المدفوع الآن', 'Paid now')}</label>
            <div className="flex items-center gap-2">
              <NumberInput value={paid} onChange={(e) => setPaid(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
              <button
                type="button"
                onClick={() => setPaid(total > 0 ? String(total) : '')}
                className="px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg whitespace-nowrap"
              >
                {L('كامل', 'Full')}
              </button>
            </div>
          </div>
        </div>

        <FieldError message={error} />

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {L('قيمة الاستلام', 'Receipt value')}: <span className="font-mono-num font-bold text-slate-900">{formatCurrency(total, currency)}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={onBack} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {L('إلغاء', 'Cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {L('حفظ', 'Save')}
            </button>
          </div>
        </div>
      </form>
    </FocusedEntryView>
  );
}
