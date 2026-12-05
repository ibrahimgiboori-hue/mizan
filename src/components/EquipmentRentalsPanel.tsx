import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Plus,
  Wrench,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  ComputedEquipmentRentalMetrics,
  EquipmentRental,
  Language,
  PartnerProfile,
  PaymentInstallment,
  ProjectState,
  RentalRateType,
} from '../types';
import {
  computeAllBoqMetrics,
  computeEquipmentRentalMetrics,
  exclFromIncl,
  formatCurrency,
  inclUnitPrice,
  round2,
} from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { buildEquipmentRentalBrief } from '../utils/briefBuilders';
import { computeEquipmentRentalImpactPreview } from '../utils/impactPreview';
import { PartnerPicker } from './PartnerPicker';
import {
  FocusedEntryView,
  INPUT_CLS,
  LABEL_CLS,
  LedgerStatStrip,
  SlideDrawer,
} from './ui/ArchitecturalKit';
import { FieldError, RowActions, TD, TH } from './ui/DataBits';
import { useFeedback } from './ui/Feedback';
import { dateProblem } from '../utils/workflowRules';
import { useDeleteGuard, useWorkflowGate } from './ui/WorkflowGate';
import { ImpactPreviewCard } from './ui/ImpactPreviewCard';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { NumberInput } from './ui/NumberInput';

interface EquipmentRentalsPanelProps {
  state: ProjectState;
  lang: Language;
  onAddRental: (rental: EquipmentRental) => void;
  onUpdateRental: (rental: EquipmentRental) => void;
  onDeleteRental: (id: string) => void;
  onAddRentalPayment: (rentalId: string, payment: PaymentInstallment) => void;
  onSavePartner: (partner: PartnerProfile) => void;
}

export function EquipmentRentalsPanel({
  state,
  lang,
  onAddRental,
  onUpdateRental,
  onDeleteRental,
  onAddRentalPayment,
  onSavePartner,
}: EquipmentRentalsPanelProps) {
  const { confirm, toast } = useFeedback();
  const isDeleteBlocked = useDeleteGuard();
  const gate = useWorkflowGate();
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const vatR = state.projectInfo.vatRate ?? 0.15;

  const metrics = useMemo(() => computeEquipmentRentalMetrics(state), [state]);
  const openBoqItems = useMemo(
    () => computeAllBoqMetrics(state).filter((m) => m.remainingQty > 0.001).map((m) => m.boqItem),
    [state]
  );
  const totals = useMemo(() => {
    const activeCount = metrics.filter((m) => m.isActive).length;
    const totalIncl = round2(metrics.reduce((s, m) => s + m.totalInclVat, 0));
    const totalPaid = round2(metrics.reduce((s, m) => s + m.paidAmountInclVat, 0));
    const totalRemaining = round2(metrics.reduce((s, m) => s + m.remainingBalanceInclVat, 0));
    const dailyRunRate = round2(
      metrics.filter((m) => m.isActive).reduce((s, m) => s + m.dailyRateExclVat, 0) * (1 + (state.projectInfo.vatRate ?? 0.15))
    );
    return { activeCount, totalIncl, totalPaid, totalRemaining, dailyRunRate };
  }, [metrics]);

  // Add/Edit form state
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [equipmentName, setEquipmentName] = useState('');
  const [lessorName, setLessorName] = useState('');
  const [boqItemId, setBoqItemId] = useState('');
  const [startDate, setStartDate] = useState(todayLocal());
  const [returnDate, setReturnDate] = useState('');
  const [rateType, setRateType] = useState<RentalRateType>('daily');
  const [rateExclVat, setRateExclVat] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Return modal state
  const [returningMetric, setReturningMetric] = useState<ComputedEquipmentRentalMetrics | null>(null);
  const [returnDateInput, setReturnDateInput] = useState(todayLocal());

  // Payment drawer state
  const [payingMetric, setPayingMetric] = useState<ComputedEquipmentRentalMetrics | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayLocal());
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);

  const openNewNow = () => {
    setEquipmentName('');
    setLessorName('');
    setBoqItemId('');
    setStartDate(todayLocal());
    setReturnDate('');
    setRateType('daily');
    setRateExclVat('');
    setNotes('');
    setFormError(null);
    setEditingId('new');
  };

  const openNew = () => {
    gate('rent_equipment', openNewNow);
  };

  const openEdit = (r: EquipmentRental) => {
    setEquipmentName(r.equipmentName);
    setLessorName(r.lessorName);
    setBoqItemId(r.boqItemId ?? '');
    setStartDate(r.startDate);
    setReturnDate(r.returnDate ?? '');
    setRateType(r.rateType);
    setRateExclVat(String(inclUnitPrice(r.rateExclVat, vatR)));
    setNotes(r.notes);
    setFormError(null);
    setEditingId(r.id);
  };

  const handleSubmitRental = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const rateIncl = Number(rateExclVat) || 0;
    const rate = rateIncl > 0 ? exclFromIncl(rateIncl, vatR) : 0;
    if (!equipmentName.trim()) {
      return setFormError(L('أدخل اسم المعدة.', 'Enter the equipment name.'));
    }
    if (!lessorName.trim()) {
      return setFormError(L('اختر أو أضف المؤجّر.', 'Select or add the lessor.'));
    }
    if (rate <= 0) {
      return setFormError(L('أدخل سعر الإيجار.', 'Enter a valid rental rate.'));
    }
    const startErr = dateProblem(state, startDate, lang);
    if (startErr) return setFormError(startErr);
    if (returnDate && returnDate < startDate) {
      return setFormError(
        L('تاريخ الإرجاع لا يمكن أن يسبق تاريخ الاستلام.', 'Return date cannot be before start date.')
      );
    }

    if (editingId && editingId !== 'new') {
      const orig = (state.equipmentRentals ?? []).find((x) => x.id === editingId);
      if (orig) {
        onUpdateRental({
          ...orig,
          equipmentName: equipmentName.trim(),
          lessorName: lessorName.trim(),
          boqItemId: boqItemId || undefined,
          startDate,
          returnDate: returnDate.trim() || undefined,
          rateType,
          rateExclVat: rate,
          notes: notes.trim(),
        });
        toast(L('تم تحديث بيانات المعدة.', 'Equipment rental updated.'));
      }
    } else {
      onAddRental({
        id: `eq-${Date.now()}`,
        equipmentName: equipmentName.trim(),
        lessorName: lessorName.trim(),
        boqItemId: boqItemId || undefined,
        startDate,
        returnDate: returnDate.trim() || undefined,
        rateType,
        rateExclVat: rate,
        payments: [],
        notes: notes.trim(),
      });
      toast(L('تم تسجيل استئجار المعدة وبدء احتساب الإيجار اليومي.', 'Equipment rental recorded.'));
    }
    setEditingId(null);
  };

  const handleConfirmReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!returningMetric) return;
    const retErr = dateProblem(state, returnDateInput, lang, {
      date: returningMetric.rental.startDate,
      labelAr: 'تاريخ استلام المعدة',
      labelEn: 'the equipment start date',
    });
    if (retErr) {
      toast(retErr, { type: 'error' });
      return;
    }
    onUpdateRental({
      ...returningMetric.rental,
      returnDate: returnDateInput,
    });
    toast(
      L(
        `تم إيقاف عداد الإيجار للمعدة "${returningMetric.rental.equipmentName}" بتاريخ ${returnDateInput}.`,
        `Stopped rental accrual for "${returningMetric.rental.equipmentName}" on ${returnDateInput}.`
      )
    );
    setReturningMetric(null);
  };

  const handleConfirmPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setPayError(null);
    if (!payingMetric) return;
    const amt = round2(Number(payAmount) || 0);
    if (amt <= 0) return setPayError(L('أدخل مبلغ الدفعة.', 'Enter the payment amount.'));
    const payErr = dateProblem(state, payDate, lang, {
      date: payingMetric.rental.startDate,
      labelAr: 'تاريخ استلام المعدة',
      labelEn: 'the equipment start date',
    });
    if (payErr) return setPayError(payErr);
    if (amt > payingMetric.remainingBalanceInclVat + 0.01) {
      return setPayError(
        L(
          `المبلغ أكبر من المتبقي المستحق (${formatCurrency(payingMetric.remainingBalanceInclVat, currency)}).`,
          `Amount exceeds remaining balance (${formatCurrency(payingMetric.remainingBalanceInclVat, currency)}).`
        )
      );
    }
    onAddRentalPayment(payingMetric.rental.id, {
      id: `eqpay-${Date.now()}`,
      date: payDate,
      amountInclVat: amt,
      note: payNote.trim() || L('دفعة إيجار معدة', 'Equipment rental payment'),
    });
    toast(L('تم تسجيل دفعة إيجار المعدة.', 'Rental payment recorded.'));
    setPayingMetric(null);
  };

  // Focused Add/Edit form
  if (editingId !== null) {
    const rentalPreview = computeEquipmentRentalImpactPreview(state, lang, {
      editingRentalId: editingId === 'new' ? null : editingId,
      equipmentName,
      lessorName,
      rateType,
      rateExclVat: (Number(rateExclVat) || 0) > 0 ? exclFromIncl(Number(rateExclVat) || 0, vatR) : 0,
      startDate,
      returnDate: returnDate.trim() || undefined,
    });

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={editingId !== 'new'}
        title={
          editingId !== 'new'
            ? L('تعديل عقد تأجير معدة', 'Edit Equipment Rental')
            : L('تسجيل تأجير معدة جديدة', 'New Equipment Rental')
        }
        onBack={() => setEditingId(null)}
        preview={<ImpactPreviewCard preview={rentalPreview} lang={lang} />}
      >
        <form onSubmit={handleSubmitRental} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('اسم المعدة *', 'Equipment Name *')}</label>
              <input
                type="text"
                autoFocus
                value={equipmentName}
                onChange={(e) => setEquipmentName(e.target.value)}
                placeholder={L('مثال: رافعة شوكية، حفار، مولد كهرباء', 'e.g. Forklift 5T, Excavator, Generator')}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('المؤجّر *', 'Lessor *')}</label>
              <PartnerPicker
                state={state}
                role="supplier"
                value={lessorName}
                onChange={setLessorName}
                onSavePartner={onSavePartner}
                lang={lang}
                placeholder={L('اختر أو أضف شركة التأجير / المؤجّر', 'Select or add lessor')}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('نظام التسعير', 'Billing Basis')}</label>
              <div className="inline-flex w-full p-1 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRateType('daily')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    rateType === 'daily'
                      ? 'bg-white text-slate-900 border border-slate-200'
                      : 'text-slate-600'
                  }`}
                >
                  {L('يومي', 'Daily')}
                </button>
                <button
                  type="button"
                  onClick={() => setRateType('monthly')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    rateType === 'monthly'
                      ? 'bg-white text-slate-900 border border-slate-200'
                      : 'text-slate-600'
                  }`}
                >
                  {L('شهري', 'Monthly')}
                </button>
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>
                {rateType === 'monthly'
                  ? L('الإيجار الشهري شامل الضريبة *', 'Monthly rate incl. VAT *')
                  : L('الإيجار اليومي شامل الضريبة *', 'Daily rate incl. VAT *')}
              </label>
              <NumberInput
                inputMode="decimal"
                step="any"
                min="0"
                value={rateExclVat}
                onChange={(e) => setRateExclVat(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('تاريخ استلام المعدة *', 'Start Date *')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>
                {L('تاريخ الإرجاع (اتركه فارغاً إذا مستمرة)', 'Return Date (blank if still on site)')}
              </label>
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('ربط ببند (اختياري)', 'Linked BOQ Item (optional)')}</label>
              <select
                value={boqItemId}
                onChange={(e) => setBoqItemId(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">{L('— عام على المشروع —', '— General Project —')}</option>
                {(editingId === 'new' ? openBoqItems : state.boqItems).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={L('موقع العمل أو رقم اللوحة / المشغّل...', 'Location, operator, or contract note...')}
              className={INPUT_CLS}
            />
          </div>

          <FieldError message={formError} />

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{L('تأجير معدة جديدة', 'Add Equipment Rental')}</span>
        </button>
      </div>

      <LedgerStatStrip
        items={[
          {
            label: L('معدات بالموقع', 'Active On Site'),
            value: String(totals.activeCount),
            subValue: `${L('يومي', 'Daily')}: ${formatCurrency(totals.dailyRunRate, currency)}`,
            tone: totals.activeCount > 0 ? 'teal' : 'default',
          },
          {
            label: L('إجمالي الإيجار المتراكم', 'Total Accrued Rent'),
            value: formatCurrency(totals.totalIncl, currency),
            subValue: `${L('المدفوع', 'Paid')}: ${formatCurrency(totals.totalPaid, currency)}`,
          },
          {
            label: L('المتبقي للمؤجّرين', 'Balance Due to Lessors'),
            value: formatCurrency(totals.totalRemaining, currency),
            tone: totals.totalRemaining > 0 ? 'violet' : 'emerald',
          },
        ]}
      />

      {metrics.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          {L('لا توجد معدات مؤجّرة مسجلة حالياً.', 'No equipment rentals recorded.')}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Wrench className="w-3.5 h-3.5 text-teal-800" />
              <span>
                {L('سجل تأجير المعدات', 'Equipment Rentals Ledger')} ({metrics.length})
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className={`${TH} text-start`}>{L('المعدة والمؤجّر', 'Equipment & Lessor')}</th>
                  <th className={`${TH} text-start`}>{L('الفترة', 'Period')}</th>
                  <th className={`${TH} text-end`}>{L('الأيام', 'Days')}</th>
                  <th className={`${TH} text-end`}>{L('أجر اليوم شامل الضريبة', 'Daily rate incl. VAT')}</th>
                  <th className={`${TH} text-end`}>{L('المتراكم', 'Accrued')}</th>
                  <th className={`${TH} text-end`}>{L('المتبقي', 'Balance Due')}</th>
                  <th className={`${TH} text-end no-print`}>{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {metrics.map((rm) => (
                  <tr key={rm.rental.id} className="hover:bg-slate-50/70">
                    <td className={`${TD} min-w-[180px]`}>
                      <div className="font-semibold text-slate-900">{rm.rental.equipmentName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{rm.rental.lessorName}</div>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <div className="font-mono-num text-xs text-slate-700">
                        {rm.rental.startDate} → {rm.isActive ? L('مستمر', 'Ongoing') : rm.rental.returnDate}
                      </div>
                    </td>
                    <td className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap`}>
                      {rm.activeDays} {L('يوم', 'd')}
                    </td>
                    <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                      {formatCurrency(round2(rm.dailyRateExclVat * (1 + vatR)), currency)}
                    </td>
                    <td className={`${TD} text-end font-mono-num font-bold text-slate-900 whitespace-nowrap`}>
                      {formatCurrency(rm.totalInclVat, currency)}
                    </td>
                    <td
                      className={`${TD} text-end font-mono-num font-bold whitespace-nowrap ${
                        rm.remainingBalanceInclVat <= 0.01
                          ? 'text-emerald-700'
                          : rm.paidAmountInclVat > 0
                          ? 'text-violet-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(rm.remainingBalanceInclVat, currency)}
{rm.overpaidInclVat > 0.01 && (<div className="text-[11px] font-semibold text-amber-700">{lang === 'ar' ? 'دفعة زائدة' : 'Overpaid'} {formatCurrency(rm.overpaidInclVat, currency)}</div>)}
                    </td>
                    <td className={`${TD} text-end whitespace-nowrap no-print`}>
                      <RowActions
                        lang={lang}
                        onEdit={() => openEdit(rm.rental)}
                        onDelete={async () => {
                          if (isDeleteBlocked('rental', rm.rental.id)) return;
                          const ok = await confirm({
                            title: L('حذف سجل تأجير المعدة؟', 'Delete this equipment rental?'),
                            message: `${rm.rental.equipmentName} — ${rm.rental.lessorName}`,
                            confirmLabel: L('حذف', 'Delete'),
                            danger: true,
                          });
                          if (ok) onDeleteRental(rm.rental.id);
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setBriefData(buildEquipmentRentalBrief(state, rm, lang))}
                          title={L('ملخص المعدة', 'Equipment Brief')}
                          aria-label={L('ملخص المعدة', 'Equipment Brief')}
                          className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {rm.isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturningMetric(rm);
                              setReturnDateInput(todayLocal());
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 hover:bg-slate-200 rounded-md"
                          >
                            <CalendarCheck2 className="w-3.5 h-3.5" />
                            <span>{L('إرجاع', 'Return')}</span>
                          </button>
                        )}
                        {rm.remainingBalanceInclVat > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingMetric(rm);
                              setPayAmount(String(rm.remainingBalanceInclVat));
                              setPayDate(todayLocal());
                              setPayNote('');
                              setPayError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>{L('سداد', 'Pay')}</span>
                          </button>
                        )}
                      </RowActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />

      {/* Return Equipment Drawer */}
      <SlideDrawer
        open={!!returningMetric}
        onClose={() => setReturningMetric(null)}
        title={L('تسجيل إرجاع المعدة', 'Mark Equipment Returned')}
        subtitle={returningMetric?.rental.equipmentName}
        size="md"
      >
        {returningMetric && (
          <form onSubmit={handleConfirmReturn} className="p-6 space-y-4">
            <div>
              <label className={LABEL_CLS}>{L('تاريخ إرجاع المعدة', 'Return Date')}</label>
              <input
                type="date"
                required
                min={returningMetric.rental.startDate}
                value={returnDateInput}
                onChange={(e) => setReturnDateInput(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturningMetric(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {L('تأكيد الإرجاع', 'Confirm Return')}
              </button>
            </div>
          </form>
        )}
      </SlideDrawer>

      {/* Equipment Payment Drawer */}
      <SlideDrawer
        open={!!payingMetric}
        onClose={() => setPayingMetric(null)}
        title={L('سداد دفعة إيجار معدة', 'Record Equipment Payment')}
        subtitle={payingMetric ? `${payingMetric.rental.equipmentName} · ${payingMetric.rental.lessorName}` : undefined}
        size="md"
      >
        {payingMetric && (
          <form onSubmit={handleConfirmPayment} className="p-6 space-y-4" noValidate>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs flex items-center justify-between">
              <span className="text-slate-600">{L('المتبقي المستحق حتى اليوم', 'Balance due to date')}</span>
              <span className="font-mono-num font-bold text-red-700">
                {formatCurrency(payingMetric.remainingBalanceInclVat, currency)}
              </span>
            </div>
            <div>
              <label className={LABEL_CLS}>{L('مبلغ الدفعة (شامل الضريبة)', 'Amount (Incl. VAT)')}</label>
              <NumberInput
                inputMode="decimal"
                step="any"
                min="0"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'paymentDate')}</label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'paymentNote')}</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <FieldError message={payError} />
            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayingMetric(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {L('حفظ الدفعة', 'Save Payment')}
              </button>
            </div>
          </form>
        )}
      </SlideDrawer>
    </div>
  );
}
