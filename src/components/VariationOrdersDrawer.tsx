import { CheckCircle2, FileDiff, Plus, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Language, ProjectState, VariationOrder, VariationOrderStatus } from '../types';
import { computeAllBoqMetrics, exclFromIncl, formatCurrency, formatNumber, lineAmounts, round2 } from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { INPUT_CLS, LABEL_CLS, SlideDrawer } from './ui/ArchitecturalKit';
import { NumberInput } from './ui/NumberInput';
import { useFeedback } from './ui/Feedback';

interface VariationOrdersDrawerProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSaveVariationOrder: (vo: VariationOrder) => void;
  onDeleteVariationOrder: (id: string) => void;
  onApplyVariationOrder: (id: string) => void;
}

export function VariationOrdersDrawer({
  open,
  state,
  lang,
  onClose,
  onSaveVariationOrder,
  onDeleteVariationOrder,
  onApplyVariationOrder,
}: VariationOrdersDrawerProps) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const { confirm } = useFeedback();
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const orders = state.variationOrders ?? [];

  const [adding, setAdding] = useState(false);
  const [voNo, setVoNo] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<VariationOrderStatus>('approved');
  const [boqItemId, setBoqItemId] = useState('');
  const [deltaQty, setDeltaQty] = useState('');
  // Entered VAT-inclusive like every other amount; the net is kept at full precision
  const [amountIncl, setAmountIncl] = useState('');
  const [notes, setNotes] = useState('');

  const boqMetrics = useMemo(() => computeAllBoqMetrics(state), [state]);
  const revisedContractExcl = useMemo(
    () => round2(boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0)),
    [boqMetrics]
  );
  const approvedAppliedExcl = useMemo(
    () => round2(orders.filter((v) => v.status === 'approved' && v.appliedToBoq).reduce((s, v) => s + v.amountExclVat, 0)),
    [orders]
  );
  const approvedAllExcl = useMemo(
    () => round2(orders.filter((v) => v.status === 'approved').reduce((s, v) => s + v.amountExclVat, 0)),
    [orders]
  );
  const originalContractExcl = round2(revisedContractExcl - approvedAppliedExcl);

  const selectedBoq = state.boqItems.find((b) => b.id === boqItemId);

  const startNew = () => {
    const nextNum = orders.length + 1;
    setVoNo(`VO-${String(nextNum).padStart(2, '0')}`);
    setDate(todayLocal());
    setTitle('');
    setStatus('approved');
    setBoqItemId('');
    setDeltaQty('');
    setAmountIncl('');
    setNotes('');
    setAdding(true);
  };

  const handleBoqOrQtyChange = (nextBoqId: string, nextQtyStr: string) => {
    setBoqItemId(nextBoqId);
    setDeltaQty(nextQtyStr);
    const boq = state.boqItems.find((b) => b.id === nextBoqId);
    const q = Number(nextQtyStr);
    if (boq && Number.isFinite(q) && q !== 0) {
      setAmountIncl(String(lineAmounts(q, boq.sellRateExclVat, vatRate).incl));
    }
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const incl = round2(Number(amountIncl) || 0);
    if (!title.trim() || Math.abs(incl) < 0.01) return;
    const amt = exclFromIncl(incl, vatRate);
    const qty = Number(deltaQty);
    onSaveVariationOrder({
      id: `vo-${Date.now()}`,
      voNo: voNo.trim() || `VO-${String(orders.length + 1).padStart(2, '0')}`,
      date: date || todayLocal(),
      title: title.trim(),
      status,
      boqItemId: boqItemId || undefined,
      deltaQty: boqItemId && Number.isFinite(qty) && qty !== 0 ? qty : undefined,
      amountExclVat: amt,
      appliedToBoq: false,
      notes: notes.trim() || undefined,
    });
    setAdding(false);
  };

  const statusText = (s: VariationOrderStatus) => {
    if (s === 'approved') return L('معتمد', 'Approved');
    if (s === 'rejected') return L('مرفوض', 'Rejected');
    return L('مسودة', 'Draft');
  };

  const statusTone = (s: VariationOrderStatus) => {
    if (s === 'approved') return 'text-emerald-700';
    if (s === 'rejected') return 'text-red-700';
    return 'text-amber-700';
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={L('أوامر التغيير', 'Variation Orders')}
      subtitle={L('المبالغ شاملة الضريبة', 'Amounts include VAT')}
      size="lg"
    >
      <div className="p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-slate-500">{L('العقد الأصلي', 'Original contract')}</div>
            <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatCurrency(round2(originalContractExcl * (1 + vatRate)), currency)}</div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-slate-500">{L('أوامر التغيير المعتمدة', 'Approved variations')}</div>
            <div className={`mt-1 font-mono-num text-sm font-bold ${approvedAllExcl >= 0 ? 'text-teal-800' : 'text-red-700'}`}>
              {approvedAllExcl > 0 ? '+' : ''}
              {formatCurrency(round2(approvedAllExcl * (1 + vatRate)), currency)}
            </div>
          </div>
          <div className="p-3 bg-teal-50/60 border border-teal-200 rounded-lg">
            <div className="text-teal-800">{L('قيمة العقد بعد التغيير', 'Revised contract')}</div>
            <div className="mt-1 font-mono-num text-sm font-bold text-teal-900">{formatCurrency(round2(revisedContractExcl * (1 + vatRate)), currency)}</div>
          </div>
        </div>

        {!adding && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              {L('إضافة أمر تغيير', 'Add variation order')}
            </button>
          </div>
        )}

        {adding && (
          <form onSubmit={submitForm} className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
            <div className="text-xs font-bold text-slate-900">{L('أمر تغيير جديد', 'New variation order')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLS}>{L('رقم الأمر', 'VO No.')}</label>
                <input type="text" value={voNo} onChange={(e) => setVoNo(e.target.value)} className={`${INPUT_CLS} font-mono-num`} required />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('التاريخ', 'Date')}</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} required />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('الحالة', 'Status')}</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as VariationOrderStatus)} className={INPUT_CLS}>
                  <option value="draft">{L('مسودة', 'Draft')}</option>
                  <option value="approved">{L('معتمد', 'Approved')}</option>
                  <option value="rejected">{L('مرفوض', 'Rejected')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>{L('وصف أمر التغيير', 'Description')}</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={L('مثال: توسعة أعمال الواجهات الزجاجية والألمنيوم', 'e.g. Expansion of glass & aluminum facade works')}
                className={INPUT_CLS}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>{L('ربط ببند من جدول الكميات (اختياري)', 'Link to BOQ item (optional)')}</label>
                <select value={boqItemId} onChange={(e) => handleBoqOrQtyChange(e.target.value, deltaQty)} className={INPUT_CLS}>
                  <option value="">{L('— بدون ربط مباشر ببند —', '— Not linked to a specific item —')}</option>
                  {state.boqItems.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>
                  {L('التعديل بالكمية (+ / -)', 'Qty delta (+ / -)')}
                  {selectedBoq ? ` (${selectedBoq.unit})` : ''}
                </label>
                <NumberInput
                  step="any"
                  inputMode="decimal"
                  disabled={!boqItemId}
                  value={deltaQty}
                  onChange={(e) => handleBoqOrQtyChange(boqItemId, e.target.value)}
                  placeholder="0"
                  className={`${INPUT_CLS} font-mono-num`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLS}>{L(`القيمة شاملة الضريبة (${currency})`, `Value incl. VAT (${currency})`)}</label>
                <NumberInput
                  step="any"
                  inputMode="decimal"
                  value={amountIncl}
                  onChange={(e) => setAmountIncl(e.target.value)}
                  placeholder="0"
                  className={`${INPUT_CLS} font-mono-num`}
                  required
                />
                {Number(amountIncl) !== 0 && (
                  <div className="mt-1 text-[11px] text-slate-500 font-mono-num">
                    {L('قبل الضريبة', 'Excl. VAT')}: {formatCurrency(round2(exclFromIncl(Number(amountIncl) || 0, vatRate)), currency)}
                  </div>
                )}
              </div>
              <div>
                <label className={LABEL_CLS}>{L('ملاحظات / مرجع الاعتماد', 'Notes / approval ref')}</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT_CLS} />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setAdding(false)} className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg">
                {L('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
                {L('حفظ أمر التغيير', 'Save VO')}
              </button>
            </div>
          </form>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 space-y-2">
              <FileDiff className="w-6 h-6 mx-auto text-slate-300" />
              <div>{L('لا توجد أوامر تغيير مسجّلة على هذا المشروع بعد.', 'No variation orders recorded yet.')}</div>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {orders.map((vo) => {
                const linkedBoq = vo.boqItemId ? state.boqItems.find((b) => b.id === vo.boqItemId) : undefined;
                const canApply = vo.status === 'approved' && !vo.appliedToBoq && Boolean(linkedBoq) && Boolean(vo.deltaQty);
                return (
                  <li key={vo.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono-num font-bold text-teal-800">{vo.voNo}</span>
                        <span className="font-semibold text-slate-900">{vo.title}</span>
                        <span className={`text-xs font-semibold ${statusTone(vo.status)}`}>· {statusText(vo.status)}</span>
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                        <span className="font-mono-num">{vo.date}</span>
                        {linkedBoq && (
                          <span>
                            · {linkedBoq.itemCode} ({vo.deltaQty && vo.deltaQty > 0 ? '+' : ''}
                            {formatNumber(vo.deltaQty ?? 0)} {linkedBoq.unit})
                          </span>
                        )}
                        {vo.appliedToBoq && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {L('مطبّق على جدول الكميات', 'Applied to BOQ')}
                          </span>
                        )}
                        {vo.notes && <span>· {vo.notes}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-end">
                        <div className="font-mono-num text-sm font-bold text-slate-900">
                          {vo.amountExclVat > 0 ? '+' : ''}
                          {formatCurrency(round2(vo.amountExclVat * (1 + vatRate)), currency)}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {L('قبل الضريبة', 'Excl.')} {formatCurrency(round2(vo.amountExclVat), currency)}
                        </div>
                      </div>

                      {canApply && (
                        <button
                          type="button"
                          onClick={() => onApplyVariationOrder(vo.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap"
                        >
                          {L('تطبيق على البند', 'Apply to BOQ')}
                        </button>
                      )}

                      {!vo.appliedToBoq && (
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await confirm({
                              title: L(`حذف أمر التغيير ${vo.voNo}؟`, `Delete variation order ${vo.voNo}?`),
                              confirmLabel: L('حذف', 'Delete'),
                              danger: true,
                            });
                            if (ok) onDeleteVariationOrder(vo.id);
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                          title={L('حذف', 'Delete')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </SlideDrawer>
  );
}
