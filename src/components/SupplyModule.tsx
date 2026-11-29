import { AlertTriangle, CheckCircle2, CreditCard, Eye, Package, Plus, Wrench } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { SubView } from '../App';
import { t } from '../i18n';
import {
  ActiveTab,
  AlertActionTarget,
  DocumentStudioRequest,
  EquipmentRental,
  Language,
  PartnerProfile,
  PaymentInstallment,
  PaymentMethod,
  ProjectState,
  SupplyDelivery,
} from '../types';
import {
  computeEquipmentRentalMetrics,
  computeMaterialVariances,
  computeSupplyMetrics,
  formatCurrency,
  formatNumber,
  getPartnerVatRate,
  round2,
} from '../utils/calculations';
import { recallChoice, rememberChoice, todayLocal } from '../utils/date';
import { loadExcel } from '../utils/excelLazy';
import { computeSupplierPaymentImpactPreview, computeSupplyImpactPreview } from '../utils/impactPreview';
import { EquipmentRentalsPanel } from './EquipmentRentalsPanel';
import { PartnerPicker } from './PartnerPicker';
import { QuickPartnerModal } from './QuickPartnerModal';
import {
  DetailsViewHeader,
  FocusedEntryView,
  INPUT_CLS,
  LABEL_CLS,
  LedgerStatStrip,
  PriorSummaryCard,
  SectionHeader,
  ViewDetailsButton,
} from './ui/ArchitecturalKit';
import {
  Chip,
  DateRangeFilter,
  ExportPrintButtons,
  FieldError,
  inDateRange,
  PrintHeader,
  RowActions,
  SearchBox,
  TD,
  TH,
} from './ui/DataBits';
import { useFeedback } from './ui/Feedback';
import { dateProblem } from '../utils/workflowRules';
import { useDeleteGuard, useWorkflowGate } from './ui/WorkflowGate';
import { ImpactPreviewCard } from './ui/ImpactPreviewCard';
import { computeReportEligibility } from '../utils/reportEligibility';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { buildSupplyDeliveryBrief } from '../utils/briefBuilders';

interface SupplyModuleProps {
  state: ProjectState;
  lang: Language;
  subView: SubView;
  onSubViewChange: (v: SubView) => void;
  onAddDelivery: (delivery: SupplyDelivery) => void;
  onUpdateDelivery: (delivery: SupplyDelivery) => void;
  onDeleteDelivery: (id: string) => void;
  onAddPayment: (deliveryId: string, payment: PaymentInstallment) => void;
  onUpdatePayment: (deliveryId: string, payment: PaymentInstallment) => void;
  onDeletePayment: (deliveryId: string, paymentId: string) => void;
  onAddRental: (rental: EquipmentRental) => void;
  onUpdateRental: (rental: EquipmentRental) => void;
  onDeleteRental: (id: string) => void;
  onAddRentalPayment: (rentalId: string, payment: PaymentInstallment) => void;
  onSavePartner: (partner: PartnerProfile) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onCreateModuleReport?: (kind: 'supply_ledger' | 'supply_variance', sourceTab: ActiveTab) => void;
  onOpenStudio?: (req: DocumentStudioRequest) => void;
  onExportReport?: () => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

type EntryState = { mode: 'new' } | { mode: 'edit'; id: string } | null;

export function SupplyModule({
  state,
  lang,
  subView,
  onSubViewChange,
  onAddDelivery,
  onUpdateDelivery,
  onDeleteDelivery,
  onAddPayment,
  onUpdatePayment,
  onDeletePayment,
  onAddRental,
  onUpdateRental,
  onDeleteRental,
  onAddRentalPayment,
  onSavePartner,
  onNavigate,
  onCreateModuleReport,
  onOpenStudio,
  onExportReport,
  initialAction,
  onConsumeAction,
}: SupplyModuleProps) {
  const { confirm, toast } = useFeedback();
  const isDeleteBlocked = useDeleteGuard();
  const gate = useWorkflowGate();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const [activeSection, setActiveSection] = useState<'materials' | 'equipment'>('materials');
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);

  const supplyMetrics = useMemo(() => computeSupplyMetrics(state), [state]);
  const rentalMetrics = useMemo(() => computeEquipmentRentalMetrics(state), [state]);
  const variances = useMemo(() => computeMaterialVariances(state), [state]);

  const supplyCapableItems = useMemo(
    () =>
      state.boqItems.filter(
        (b) =>
          b.scopeType !== 'Labor Only' &&
          state.projectInfo.projectMode !== 'Labor Only' &&
          state.materialRecipes.some((m) => m.boqItemId === b.id)
      ),
    [state.boqItems, state.materialRecipes, state.projectInfo.projectMode]
  );

  // ---------------- Details-view filters ----------------
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'alt'>('all');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [quickAddSupplierOpen, setQuickAddSupplierOpen] = useState(false);

  // ---------------- Entry form state ----------------
  const [entry, setEntry] = useState<EntryState>(null);
  const [selectedBoqId, setSelectedBoqId] = useState('');
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(todayLocal());
  const [deliveredQty, setDeliveredQty] = useState('');
  const [actualUnitPrice, setActualUnitPrice] = useState('');
  const [useAltSupplier, setUseAltSupplier] = useState(false);
  const [altSupplierName, setAltSupplierName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Single Payment');
  const [initialPaidAmount, setInitialPaidAmount] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // ---------------- Payments ledger state ----------------
  const [ledgerId, setLedgerId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(todayLocal());
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  const boqMaterials = state.materialRecipes.filter((m) => m.boqItemId === selectedBoqId);
  const activeBoq = state.boqItems.find((b) => b.id === selectedBoqId);
  const activeMat = state.materialRecipes.find((m) => m.id === selectedMaterialId);
  const defaultSupplier = activeMat?.assignedSupplierName || activeBoq?.primarySupplierName || '';
  const resolvedSupplier = useAltSupplier ? altSupplierName.trim() : defaultSupplier;

  const pickBoq = (boqId: string, materialId?: string) => {
    setSelectedBoqId(boqId);
    const mats = state.materialRecipes.filter((m) => m.boqItemId === boqId);
    const mat = mats.find((m) => m.id === materialId) ?? mats[0];
    setSelectedMaterialId(mat?.id ?? '');
    setActualUnitPrice(mat ? String(mat.approvedUnitPriceExclVat) : '');
  };

  const openNewEntry = (boqId?: string, materialId?: string) => {
    const remembered = recallChoice('supply_boq');
    const startBoq =
      boqId ??
      (supplyCapableItems.some((b) => b.id === remembered) ? remembered : supplyCapableItems[0]?.id ?? '');
    pickBoq(startBoq, materialId ?? recallChoice('supply_mat'));
    setDeliveryDate(todayLocal());
    setDeliveredQty('');
    setUseAltSupplier(false);
    setAltSupplierName('');
    setPaymentMethod('Single Payment');
    setInitialPaidAmount('');
    setDeliveryNotes('');
    setSavedNotice(null);
    setFormError(null);
    setEntry({ mode: 'new' });
  };

  const openEditEntry = (d: SupplyDelivery) => {
    setSelectedBoqId(d.boqItemId);
    setSelectedMaterialId(d.materialId);
    setDeliveryDate(d.date);
    setDeliveredQty(String(d.deliveredQty));
    setActualUnitPrice(String(d.actualUnitPriceExclVat));
    const mat = state.materialRecipes.find((m) => m.id === d.materialId);
    const boq = state.boqItems.find((b) => b.id === d.boqItemId);
    const primary = mat?.assignedSupplierName || boq?.primarySupplierName || '';
    const isAlt = d.isAlternativeSupplier || d.supplierName !== primary;
    setUseAltSupplier(isAlt);
    setAltSupplierName(isAlt ? d.supplierName : '');
    setPaymentMethod(d.paymentMethod);
    setInitialPaidAmount('');
    setDeliveryNotes(d.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ mode: 'edit', id: d.id });
  };

  const openLedger = (deliveryId: string) => {
    const sm = supplyMetrics.find((m) => m.delivery.id === deliveryId);
    setLedgerId(deliveryId);
    setPayDate(todayLocal());
    setPayAmount(sm && sm.remainingBalanceInclVat > 0 ? String(sm.remainingBalanceInclVat) : '');
    setPayNote('');
    setEditingPaymentId(null);
    setPayError(null);
    setSavedNotice(null);
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.intent === 'record_supply' && initialAction.boqItemId) {
      openNewEntry(initialAction.boqItemId, initialAction.materialId);
    } else if (initialAction.intent === 'pay_supplier' && initialAction.deliveryId) {
      openLedger(initialAction.deliveryId);
    } else if (initialAction.intent === 'inspect_supply' && initialAction.boqItemId) {
      const boq = state.boqItems.find((b) => b.id === initialAction.boqItemId);
      if (boq) {
        setSearchQuery(boq.itemCode);
        setStatusFilter('all');
        onSubViewChange('details');
      }
    }
    onConsumeAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction?.nonce]);

  // ---------------- Totals ----------------
  const totalBilledIncl = round2(supplyMetrics.reduce((s, m) => s + m.totalInclVat, 0));
  const totalPaidIncl = round2(supplyMetrics.reduce((s, m) => s + m.paidAmountInclVat, 0));
  const totalRemainingIncl = round2(supplyMetrics.reduce((s, m) => s + m.remainingBalanceInclVat, 0));
  const overConsumed = variances.filter((v) => v.isOverConsumed);

  const supplierSummary = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number; remaining: number }>();
    for (const sm of supplyMetrics) {
      const k = sm.delivery.supplierName;
      const cur = map.get(k) ?? { name: k, count: 0, total: 0, remaining: 0 };
      cur.count += 1;
      cur.total = round2(cur.total + sm.totalInclVat);
      cur.remaining = round2(cur.remaining + sm.remainingBalanceInclVat);
      map.set(k, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.remaining - a.remaining || b.total - a.total);
  }, [supplyMetrics]);

  // =====================================================================
  // ENTRY: record / edit a delivery
  // =====================================================================
  if (entry) {
    const isEdit = entry.mode === 'edit';
    const editing = isEdit ? state.supplyDeliveries.find((d) => d.id === entry.id) : undefined;
    const qtyNum = Number(deliveredQty) || 0;
    const priceNum = Number(actualUnitPrice) || 0;
    const supplierVat = getPartnerVatRate(state, 'supplier', resolvedSupplier || defaultSupplier);
    const lineIncl = round2(qtyNum * priceNum * (1 + supplierVat));
    const paidNum = Number(initialPaidAmount) || 0;

    // "Before" figures must not include the record being edited
    const baseState: ProjectState = isEdit
      ? { ...state, supplyDeliveries: state.supplyDeliveries.filter((d) => d.id !== entry.id) }
      : state;

    const prior = computeSupplyMetrics(baseState).filter((sm) => sm.delivery.materialId === selectedMaterialId);
    const priorQty = round2(prior.reduce((s, m) => s + m.delivery.deliveredQty, 0));
    const priorValue = round2(prior.reduce((s, m) => s + m.totalInclVat, 0));
    const supplierOpen = round2(
      computeSupplyMetrics(baseState)
        .filter((sm) => sm.delivery.supplierName === (resolvedSupplier || defaultSupplier))
        .reduce((s, m) => s + m.remainingBalanceInclVat, 0)
    );
    const needQty = activeBoq && activeMat ? round2(activeBoq.contractQty * activeMat.qtyPerBoqUnit) : 0;

    const close = () => {
      setEntry(null);
      setSavedNotice(null);
    };

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      if (!selectedBoqId || !selectedMaterialId) {
        setFormError(L('اختر البند والمادة.', 'Choose an item and material.'));
        return;
      }
      if (qtyNum <= 0) {
        setFormError(L('أدخل الكمية الموردة.', 'Enter the delivered quantity.'));
        return;
      }
      const dErr = dateProblem(state, deliveryDate, lang);
      if (dErr) {
        setFormError(dErr);
        return;
      }
      if (useAltSupplier && !altSupplierName.trim()) {
        setFormError(L('اختر اسم المورد البديل.', 'Choose the alternative supplier.'));
        return;
      }
      if (!isEdit && paidNum > lineIncl + 0.005) {
        setFormError(L('المبلغ المدفوع أكبر من قيمة التوريد.', 'Paid amount exceeds the delivery value.'));
        return;
      }
      if (!(resolvedSupplier || defaultSupplier)) {
        setFormError(
          L(
            'هذه المادة بدون مورد. فعّل «مورد بديل» واختر المورد، أو أسند موردًا للمادة من جدول الكميات.',
            'This material has no supplier. Pick an alternative supplier, or assign one in the BOQ.'
          )
        );
        return;
      }
      const supplierName = resolvedSupplier || defaultSupplier;

      if (isEdit && editing) {
        const newTotal = lineIncl;
        const paid = round2(editing.payments.reduce((s, p) => s + p.amountInclVat, 0));
        if (paid > newTotal + 0.005) {
          setFormError(
            L(
              `المدفوع على هذا التوريد (${formatCurrency(paid, currency)}) أكبر من القيمة الجديدة. عدّل الدفعات أولاً.`,
              `Payments on this delivery (${formatCurrency(paid, currency)}) exceed the new value. Adjust payments first.`
            )
          );
          return;
        }
        onUpdateDelivery({
          ...editing,
          date: deliveryDate,
          boqItemId: selectedBoqId,
          materialId: selectedMaterialId,
          deliveredQty: qtyNum,
          actualUnitPriceExclVat: priceNum,
          supplierName,
          isAlternativeSupplier: useAltSupplier,
          paymentMethod,
          notes: deliveryNotes.trim(),
        });
        toast(L('تم حفظ تعديل التوريد.', 'Delivery updated.'));
        close();
        return;
      }

      const payments: PaymentInstallment[] =
        paidNum > 0
          ? [
              {
                id: `pay-${Date.now()}`,
                date: deliveryDate,
                amountInclVat: round2(paidNum),
                note: L('دفعة عند التوريد', 'Paid on delivery'),
              },
            ]
          : [];
      onAddDelivery({
        id: `sup-${Date.now()}`,
        date: deliveryDate,
        boqItemId: selectedBoqId,
        materialId: selectedMaterialId,
        deliveredQty: qtyNum,
        actualUnitPriceExclVat: priceNum,
        supplierName,
        isAlternativeSupplier: useAltSupplier,
        paymentMethod,
        payments,
        notes: deliveryNotes.trim(),
      });
      rememberChoice('supply_boq', selectedBoqId);
      rememberChoice('supply_mat', selectedMaterialId);
      setSavedNotice(
        L(
          `تم تسجيل توريد ${formatNumber(qtyNum)} ${activeMat?.unit ?? ''} (${activeMat?.materialName ?? ''}) بقيمة ${formatCurrency(lineIncl, currency)}.`,
          `Recorded ${formatNumber(qtyNum)} ${activeMat?.unit ?? ''} (${activeMat?.materialName ?? ''}) worth ${formatCurrency(lineIncl, currency)}.`
        )
      );
      setDeliveredQty('');
      setInitialPaidAmount('');
      setDeliveryNotes('');
    };

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل توريد', 'Edit delivery') : t(lang, 'recordDelivery')}
        subtitle={activeBoq ? `${activeBoq.itemCode} · ${activeMat?.materialName ?? ''}` : undefined}
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={
          <div className="space-y-4">
            <ImpactPreviewCard
              preview={computeSupplyImpactPreview(baseState, lang, {
                boqItemId: selectedBoqId,
                materialId: selectedMaterialId,
                deliveredQty: qtyNum,
                actualUnitPriceExclVat: priceNum,
                supplierName: resolvedSupplier,
                initialPaidInclVat: isEdit ? 0 : paidNum,
              })}
              lang={lang}
            />
            {activeMat && (
              <PriorSummaryCard
                lang={lang}
                title={L('المسجّل سابقاً لهذه المادة', 'Already recorded for this material')}
                isEmpty={prior.length === 0}
                emptyText={L('لا توجد توريدات سابقة لهذه المادة.', 'No previous deliveries of this material.')}
                items={[
                  { label: L('عدد التوريدات', 'Deliveries'), value: String(prior.length) },
                  {
                    label: L('الكمية الموردة / الاحتياج', 'Delivered / needed'),
                    value: `${formatNumber(priorQty, 0)} / ${formatNumber(needQty, 0)} ${activeMat.unit}`,
                  },
                  { label: L('قيمتها (شامل الضريبة)', 'Value (incl. VAT)'), value: formatCurrency(priorValue, currency) },
                  {
                    label: L('متبقي للمورد', 'Owed to supplier'),
                    value: formatCurrency(supplierOpen, currency),
                    tone: supplierOpen > 0 ? 'red' : 'emerald',
                  },
                ]}
                onViewDetails={() => {
                  setSearchQuery(activeMat.materialName);
                  setStatusFilter('all');
                  close();
                  onSubViewChange('details');
                }}
              />
            )}
          </div>
        }
      >
        <form onSubmit={submit} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'boqItem')}</label>
              <select value={selectedBoqId} onChange={(e) => pickBoq(e.target.value)} className={INPUT_CLS}>
                {supplyCapableItems.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'material')}</label>
              <select
                value={selectedMaterialId}
                onChange={(e) => {
                  setSelectedMaterialId(e.target.value);
                  const mat = state.materialRecipes.find((m) => m.id === e.target.value);
                  if (mat) setActualUnitPrice(String(mat.approvedUnitPriceExclVat));
                }}
                className={INPUT_CLS}
              >
                {boqMaterials.map((mat) => (
                  <option key={mat.id} value={mat.id}>
                    {mat.materialName} ({mat.unit})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'deliveryDate')}</label>
              <input
                type="date"
                required
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>
                {t(lang, 'deliveredQty')} {activeMat ? `(${activeMat.unit})` : ''}
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                autoFocus
                value={deliveredQty}
                onChange={(e) => setDeliveredQty(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'actualUnitPrice')}</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={actualUnitPrice}
                onChange={(e) => setActualUnitPrice(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className={`${INPUT_CLS} font-mono-num`}
              />
              {activeMat && priceNum > activeMat.approvedUnitPriceExclVat + 0.001 && (
                <p className="mt-1 text-[11px] text-amber-800">
                  {L('أعلى من السعر المعتمد', 'Above approved price')} ({formatNumber(activeMat.approvedUnitPriceExclVat)})
                </p>
              )}
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-3">
              <span className="text-slate-600 shrink-0">{t(lang, 'assignedSupplierCol')}:</span>
              <span className="font-semibold text-slate-900 truncate">{defaultSupplier || '—'}</span>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useAltSupplier}
                onChange={(e) => setUseAltSupplier(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>{t(lang, 'useAltSupplier')}</span>
            </label>
            {useAltSupplier && (
              <PartnerPicker
                state={state}
                lang={lang}
                role="supplier"
                value={altSupplierName}
                onChange={setAltSupplierName}
                onSavePartner={onSavePartner}
                required
                placeholder={t(lang, 'altSupplierLabel')}
              />
            )}
            {supplierVat === 0 && (
              <p className="text-[11px] text-slate-600">
                {L('هذا المورد غير مسجل في الضريبة — لن تُضاف 15%.', 'Supplier not VAT-registered — no 15% added.')}
              </p>
            )}
          </div>

          {isEdit ? (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
              {L(
                'الدفعات المسجلة على هذا التوريد تبقى كما هي. لتعديلها استخدم زر "الدفعات" في السجل التفصيلي.',
                'Recorded payments stay unchanged. Use "Payments" in the detailed records to edit them.'
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>{t(lang, 'paymentMethod')}</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className={INPUT_CLS}
                >
                  <option value="Single Payment">{t(lang, 'singlePayment')}</option>
                  <option value="Installments">{t(lang, 'installments')}</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>
                  {L('المدفوع الآن (اختياري)', 'Paid now (optional)')}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={initialPaidAmount}
                    onChange={(e) => setInitialPaidAmount(e.target.value)}
                    onWheel={(e) => (e.target as HTMLInputElement).blur()}
                    placeholder="0"
                    className={`flex-1 min-w-0 ${INPUT_CLS} font-mono-num`}
                  />
                  {lineIncl > 0 && (
                    <button
                      type="button"
                      onClick={() => setInitialPaidAmount(String(lineIncl))}
                      className="px-2.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      {L('كامل', 'Full')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
            <input
              type="text"
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
              placeholder={L('رقم الفاتورة أو سند الاستلام…', 'Invoice / delivery note no.…')}
              className={INPUT_CLS}
            />
          </div>

          <FieldError message={formError} />

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600">
              {L('قيمة التوريد', 'Delivery value')}:{' '}
              <span className="font-mono-num font-bold text-slate-900">{formatCurrency(lineIncl, currency)}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={close} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
                {t(lang, 'cancel')}
              </button>
              <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
                {isEdit ? L('حفظ التعديل', 'Save changes') : t(lang, 'saveEntryBtn')}
              </button>
            </div>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  // =====================================================================
  // PAYMENTS for one delivery (add / edit / delete)
  // =====================================================================
  const ledgerMetric = ledgerId ? supplyMetrics.find((m) => m.delivery.id === ledgerId) : undefined;
  if (ledgerMetric) {
    const editingPay = editingPaymentId
      ? ledgerMetric.delivery.payments.find((p) => p.id === editingPaymentId)
      : undefined;
    const maxAllowed = round2(ledgerMetric.remainingBalanceInclVat + (editingPay?.amountInclVat ?? 0));
    const amt = Number(payAmount) || 0;

    const close = () => {
      setLedgerId(null);
      setSavedNotice(null);
    };

    const submitPayment = (e: React.FormEvent) => {
      e.preventDefault();
      setPayError(null);
      if (amt <= 0) {
        setPayError(L('أدخل مبلغ الدفعة.', 'Enter the payment amount.'));
        return;
      }
      if (amt > maxAllowed + 0.005) {
        setPayError(
          L(`المبلغ أكبر من المتبقي (${formatCurrency(maxAllowed, currency)}).`, `Amount exceeds the balance (${formatCurrency(maxAllowed, currency)}).`)
        );
        return;
      }
      if (editingPay) {
        onUpdatePayment(ledgerMetric.delivery.id, { ...editingPay, date: payDate, amountInclVat: round2(amt), note: payNote.trim() });
        setSavedNotice(L('تم حفظ تعديل الدفعة.', 'Payment updated.'));
      } else {
        onAddPayment(ledgerMetric.delivery.id, {
          id: `pay-${Date.now()}`,
          date: payDate,
          amountInclVat: round2(amt),
          note: payNote.trim() || L('دفعة', 'Payment'),
        });
        setSavedNotice(
          L(
            `تم تسجيل دفعة ${formatCurrency(amt, currency)} للمورد ${ledgerMetric.delivery.supplierName}.`,
            `Recorded ${formatCurrency(amt, currency)} to ${ledgerMetric.delivery.supplierName}.`
          )
        );
      }
      setEditingPaymentId(null);
      setPayAmount('');
      setPayNote('');
    };

    const formVisible = ledgerMetric.remainingBalanceInclVat > 0.005 || !!editingPay;

    return (
      <FocusedEntryView
        lang={lang}
        title={`${t(lang, 'managePayments')} — ${ledgerMetric.delivery.supplierName}`}
        subtitle={`${ledgerMetric.material?.materialName ?? ''} · ${ledgerMetric.delivery.date} · ${formatCurrency(ledgerMetric.totalInclVat, currency)}`}
        onBack={close}
        savedNotice={savedNotice}
        preview={
          <ImpactPreviewCard
            preview={computeSupplierPaymentImpactPreview(state, lang, {
              deliveryId: ledgerMetric.delivery.id,
              amountInclVat: editingPay ? amt - editingPay.amountInclVat : amt,
            })}
            lang={lang}
          />
        }
      >
        <div className="p-6 space-y-5">
          {formVisible ? (
            <form onSubmit={submitPayment} className="space-y-4" noValidate>
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  {editingPay ? L('تعديل دفعة', 'Edit payment') : t(lang, 'addPaymentEntry')}
                </span>
                {!editingPay && (
                  <button
                    type="button"
                    onClick={() => setPayAmount(String(ledgerMetric.remainingBalanceInclVat))}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline"
                  >
                    {L('كامل المتبقي', 'Full balance')} ({formatCurrency(ledgerMetric.remainingBalanceInclVat, currency)})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={LABEL_CLS}>{t(lang, 'paymentDate')}</label>
                  <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
                </div>
                <div>
                  <label className={LABEL_CLS}>
                    {t(lang, 'paidAmount')} ({t(lang, 'inclVat')})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    onWheel={(e) => (e.target as HTMLInputElement).blur()}
                    className={`${INPUT_CLS} font-mono-num`}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLS}>{t(lang, 'paymentNote')}</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={L('مرجع التحويل أو السند...', 'Transfer ref / note')}
                  className={INPUT_CLS}
                />
              </div>
              <FieldError message={payError} />
              <div className="flex items-center justify-end gap-2.5">
                {editingPay && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPaymentId(null);
                      setPayAmount('');
                      setPayNote('');
                      setPayError(null);
                    }}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {L('إلغاء التعديل', 'Cancel edit')}
                  </button>
                )}
                <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
                  {editingPay ? L('حفظ التعديل', 'Save changes') : t(lang, 'addPaymentEntry')}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-900">
              {t(lang, 'paidInFull')}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="text-xs font-semibold text-slate-600">
              {L('الدفعات المسجلة على هذه الفاتورة', 'Payments on this invoice')} ({ledgerMetric.delivery.payments.length})
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {ledgerMetric.delivery.payments.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">{t(lang, 'unpaid')}</div>
              ) : (
                ledgerMetric.delivery.payments.map((p) => (
                  <div
                    key={p.id}
                    className={`px-4 py-2.5 flex items-center justify-between gap-3 ${p.id === editingPaymentId ? 'bg-teal-50/60' : ''}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">
                        <span className="font-mono-num">{p.date}</span> ·{' '}
                        <span className="font-mono-num">{formatCurrency(p.amountInclVat, currency)}</span>
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {p.note}
                        {p.groupRef ? ` · ${L('جزء من دفعة على الحساب', 'part of an on-account payment')}` : ''}
                      </div>
                    </div>
                    <RowActions
                      lang={lang}
                      onEdit={() => {
                        setEditingPaymentId(p.id);
                        setPayDate(p.date);
                        setPayAmount(String(p.amountInclVat));
                        setPayNote(p.note);
                        setPayError(null);
                        setSavedNotice(null);
                      }}
                      onDelete={async () => {
                        const ok = await confirm({
                          title: L('حذف هذه الدفعة؟', 'Delete this payment?'),
                          message: `${p.date} · ${formatCurrency(p.amountInclVat, currency)}`,
                          confirmLabel: L('حذف', 'Delete'),
                          danger: true,
                        });
                        if (ok) {
                          if (editingPaymentId === p.id) setEditingPaymentId(null);
                          onDeletePayment(ledgerMetric.delivery.id, p.id);
                        }
                      }}
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </FocusedEntryView>
    );
  }

  const recordButton = (
    <button
      onClick={() => gate('record_supply', () => openNewEntry())}
      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
    >
      <Plus className="w-4 h-4" />
      <span>{t(lang, 'recordDelivery')}</span>
    </button>
  );

  // =====================================================================
  // DETAILS: full history, filters, edit, export, print
  // =====================================================================
  if (subView === 'details') {
    const q = searchQuery.trim().toLowerCase();
    const filtered = supplyMetrics.filter((sm) => {
      if (statusFilter === 'unpaid' && sm.paymentStatus === 'Paid in Full') return false;
      if (statusFilter === 'alt' && !sm.delivery.isAlternativeSupplier) return false;
      if (supplierFilter && sm.delivery.supplierName !== supplierFilter) return false;
      if (!inDateRange(sm.delivery.date, dateFrom, dateTo)) return false;
      if (q) {
        const hay = `${sm.boqItem?.itemCode ?? ''} ${sm.material?.materialName ?? ''} ${sm.delivery.supplierName} ${sm.delivery.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const fTotal = round2(filtered.reduce((s, m) => s + m.totalInclVat, 0));
    const fPaid = round2(filtered.reduce((s, m) => s + m.paidAmountInclVat, 0));
    const fRemain = round2(filtered.reduce((s, m) => s + m.remainingBalanceInclVat, 0));

    const handleExport = async () => {
      const { exportCustomReport } = await loadExcel();
      exportCustomReport(
        3,
        state,
        { specificDate: '', dateFrom, dateTo, boqItemId: '', supplierName: supplierFilter, subcontractorName: '' },
        lang
      );
      onExportReport?.();
    };

    return (
      <div className="space-y-5">
        <PrintHeader
          title={`${t(lang, 'supplyTitle')} — ${lang === 'ar' ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn}`}
          subtitle={`${state.projectInfo.quotationRef}${dateFrom || dateTo ? ` · ${dateFrom || '…'} → ${dateTo || '…'}` : ''}${supplierFilter ? ` · ${supplierFilter}` : ''}`}
        />
        <DetailsViewHeader
          lang={lang}
          title={L('سجل التوريدات', 'Supply Ledger')}
          subtitle={L('بحث، تعديل، وتصدير.', 'Search, edit, and export.')}
          onBack={() => onSubViewChange('home')}
          actions={
            <>
              <ExportPrintButtons lang={lang} onExport={handleExport} />
              {recordButton}
            </>
          }
        />

        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder={t(lang, 'searchSupply')} />
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg max-w-[260px]"
            >
              <option value="">{L('كل الموردين', 'All suppliers')}</option>
              {supplierSummary.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
              <Chip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>
                {t(lang, 'filterAll')}
              </Chip>
              <Chip active={statusFilter === 'unpaid'} onClick={() => setStatusFilter('unpaid')} tone="red">
                {t(lang, 'filterUnpaidPartial')}
              </Chip>
              <Chip active={statusFilter === 'alt'} onClick={() => setStatusFilter('alt')}>
                {t(lang, 'filterAltSupplier')}
              </Chip>
            </div>
          </div>
          <DateRangeFilter
            lang={lang}
            from={dateFrom}
            to={dateTo}
            onChange={(f, tt) => {
              setDateFrom(f);
              setDateTo(tt);
            }}
          />
        </div>

        <LedgerStatStrip
          items={[
            { label: L(`القيمة (${filtered.length} توريد)`, `Value (${filtered.length})`), value: formatCurrency(fTotal, currency) },
            { label: t(lang, 'totalPaidToSuppliers'), value: formatCurrency(fPaid, currency), tone: 'emerald' },
            { label: t(lang, 'totalRemainingSuppliers'), value: formatCurrency(fRemain, currency), tone: fRemain > 0 ? 'red' : 'emerald' },
          ]}
        />

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className={`${TH} text-start`}>{t(lang, 'deliveryDate')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'material')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'supplier')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'deliveredQty')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'inclVat')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'remainingBalance')}</th>
                  <th className={`${TH} text-end no-print sticky end-0 bg-slate-50`}>{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filtered.map((sm) => (
                    <tr key={sm.delivery.id} className="hover:bg-slate-50/70">
                      <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{sm.delivery.date}</td>
                      <td className={`${TD} min-w-[190px] max-w-[280px]`}>
                        <div className="font-medium text-slate-900">{sm.material?.materialName ?? '—'}</div>
                        <div className="text-xs text-slate-500 leading-snug">
                          {sm.boqItem
                            ? (lang === 'ar' ? sm.boqItem.descriptionAr : sm.boqItem.descriptionEn) || sm.boqItem.itemCode
                            : '—'}
                        </div>
                      </td>
                      <td className={`${TD} min-w-[160px] max-w-[240px]`}>
                        <div className="text-slate-900 font-medium leading-snug" title={sm.delivery.supplierName}>
                          {sm.delivery.supplierName}
                        </div>
                      </td>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                        {formatNumber(sm.delivery.deliveredQty)} {sm.material?.unit}
                      </td>
                      <td className={`${TD} text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap`}>
                        {formatCurrency(sm.totalInclVat, currency)}
                      </td>
                      <td className={`${TD} text-end whitespace-nowrap`}>
                        <div
                          className={`font-mono-num font-semibold ${
                            sm.remainingBalanceInclVat <= 0.01
                              ? 'text-emerald-700'
                              : sm.paymentStatus === 'Partially Paid'
                              ? 'text-violet-700'
                              : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(sm.remainingBalanceInclVat, currency)}
{sm.overpaidInclVat > 0.01 && (<div className="text-[11px] font-semibold text-amber-700">{lang === 'ar' ? 'دفعة زائدة' : 'Overpaid'} {formatCurrency(sm.overpaidInclVat, currency)}</div>)}
                        </div>
                      </td>
                      <td className={`${TD} text-end whitespace-nowrap no-print sticky end-0 bg-white`}>
                        <RowActions
                          lang={lang}
                          onEdit={() => openEditEntry(sm.delivery)}
                          onDelete={async () => {
                            if (isDeleteBlocked('delivery', sm.delivery.id)) return;
                            const ok = await confirm({
                              title: L('حذف هذا التوريد؟', 'Delete this delivery?'),
                              message: L(
                                `${sm.material?.materialName ?? ''} · ${sm.delivery.date} · ${formatCurrency(sm.totalInclVat, currency)}${sm.delivery.payments.length ? ` — ومعه ${sm.delivery.payments.length} دفعة مسجلة` : ''}`,
                                `${sm.material?.materialName ?? ''} · ${sm.delivery.date} · ${formatCurrency(sm.totalInclVat, currency)}${sm.delivery.payments.length ? ` — with ${sm.delivery.payments.length} payment(s)` : ''}`
                              ),
                              confirmLabel: L('حذف', 'Delete'),
                              danger: true,
                            });
                            if (ok) onDeleteDelivery(sm.delivery.id);
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setBriefData(buildSupplyDeliveryBrief(state, sm, lang))}
                            className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                            title={L('بطاقة مختصرة', 'Quick Brief')}
                            aria-label={L('بطاقة مختصرة', 'Quick Brief')}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {sm.remainingBalanceInclVat > 0.01 ? (
                            <button
                              type="button"
                              onClick={() => openLedger(sm.delivery.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{L('سداد', 'Pay')}</span>
                            </button>
                          ) : sm.delivery.payments.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => openLedger(sm.delivery.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md"
                            >
                              <span>{L('السجل', 'History')} ({sm.delivery.payments.length})</span>
                            </button>
                          ) : null}
                        </RowActions>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <VarianceTable lang={lang} variances={variances} boqItems={state.boqItems} />
        <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
      </div>
    );
  }

  // =====================================================================
  // HOME: Materials Supply + Equipment Rentals tabs
  // =====================================================================
  const activeRentalsCount = rentalMetrics.filter((r) => r.isActive).length;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'supplyTitle')}
        subtitle={t(lang, 'supplySubtitle')}
        actions={
          <>
            {(onCreateModuleReport || onOpenStudio) && (() => {
              const elig = computeReportEligibility(state);
              return (
                <ModuleReportsMenu
                  lang={lang}
                  items={[
                    ...(onCreateModuleReport
                      ? [
                          {
                            id: 'sup-ledger',
                            kind: 'report' as const,
                            label: L('تقرير المواد والمعدات والسداد', 'Materials & Equipment Report'),
                            disabled: !elig.moduleReports.supply_ledger.available,
                            onSelect: () => onCreateModuleReport('supply_ledger', 'supply'),
                          },
                          {
                            id: 'sup-var',
                            kind: 'report' as const,
                            label: L('تقرير فروقات الاستهلاك', 'Consumption Variance Report'),
                            disabled: !elig.moduleReports.supply_variance.available,
                            onSelect: () => onCreateModuleReport('supply_variance', 'supply'),
                          },
                        ]
                      : []),
                    ...(onOpenStudio
                      ? [
                          {
                            id: 'sup-stmt',
                            kind: 'letter' as const,
                            label: L('إشعار استحقاق وكشف حساب مورد / مؤجّر', 'Supplier / Lessor Payable Notice'),
                            disabled: !elig.supplierStatement.available,
                            onSelect: () => onOpenStudio({ kind: 'supplier_statement', sourceTab: 'supply' }),
                          },
                        ]
                      : []),
                  ]}
                />
              );
            })()}
            {activeSection === 'materials' && recordButton}
          </>
        }
      />

      {/* Clean 2-tab switch: Materials Supply vs. Equipment Rentals */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
        <button
          type="button"
          onClick={() => setActiveSection('materials')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'materials'
              ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>{L('توريد المواد', 'Materials Supply')}</span>
          <span className="font-mono-num text-[11px] text-slate-500">({supplyMetrics.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('equipment')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
            activeSection === 'equipment'
              ? 'bg-white text-teal-800 shadow-sm border border-slate-200'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>{L('تأجير المعدات', 'Equipment Rentals')}</span>
          <span className="font-mono-num text-[11px] text-teal-700">
            ({rentalMetrics.length}
            {activeRentalsCount > 0 ? ` · ${activeRentalsCount} ${L('بالموقع', 'on site')}` : ''})
          </span>
        </button>
      </div>

      {activeSection === 'equipment' ? (
        <EquipmentRentalsPanel
          state={state}
          lang={lang}
          onAddRental={onAddRental}
          onUpdateRental={onUpdateRental}
          onDeleteRental={onDeleteRental}
          onAddRentalPayment={onAddRentalPayment}
          onSavePartner={onSavePartner}
        />
      ) : (
        <>
      <QuickPartnerModal
        open={quickAddSupplierOpen}
        role="supplier"
        lang={lang}
        onClose={() => setQuickAddSupplierOpen(false)}
        onSavePartner={onSavePartner}
      />

      <LedgerStatStrip
        items={[
          {
            label: t(lang, 'totalBilledInclVat'),
            value: formatCurrency(totalBilledIncl, currency),
            subValue: L(`${supplyMetrics.length} توريد مسجل`, `${supplyMetrics.length} deliveries`),
          },
          {
            label: t(lang, 'totalPaidToSuppliers'),
            value: formatCurrency(totalPaidIncl, currency),
            tone: 'emerald',
            progressPct: totalBilledIncl > 0 ? round2((totalPaidIncl / totalBilledIncl) * 100) : 0,
          },
          {
            label: t(lang, 'totalRemainingSuppliers'),
            value: formatCurrency(totalRemainingIncl, currency),
            tone: totalRemainingIncl > 0 ? 'red' : 'emerald',
          },
          {
            label: t(lang, 'overConsumptionAlerts'),
            value: String(overConsumed.length),
            tone: overConsumed.length > 0 ? 'red' : 'emerald',
            subValue: L('حد التسامح +5%', 'Tolerance +5%'),
          },
        ]}
      />

      {overConsumed.length > 0 && (
        <div className="bg-red-50/60 border border-red-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-red-900">
            <AlertTriangle className="w-4 h-4" />
            {L('تجاوز الاستهلاك', 'Over-Consumption')}
          </div>
          <ul className="space-y-1">
            {overConsumed.slice(0, 3).map((v) => {
              const boq = state.boqItems.find((b) => b.id === v.boqItemId);
              const boqName = boq
                ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || v.itemCode
                : v.itemCode;
              return (
                <li key={v.materialId} className="text-xs text-red-900 flex flex-wrap gap-x-2">
                  <span className="font-semibold">{boqName}</span>
                  <span>— {v.materialName}</span>
                  <span className="font-mono-num">
                    {L('توريد', 'supply')} {v.materialSupplyPct.toFixed(0)}% / {L('إنجاز', 'progress')} {v.itemWorkProgressPct.toFixed(0)}% ·{' '}
                    {L('زائد', 'excess')} {formatNumber(v.excessQty)} {v.unit}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {supplierSummary.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-slate-900">
            {L('ملخص الموردين', 'By Supplier')}
          </div>
          <ul className="divide-y divide-slate-100">
            {supplierSummary.slice(0, 6).map((s) => (
              <li key={s.name}>
                <button
                  type="button"
                  onClick={() => {
                    setSupplierFilter(s.name);
                    setSearchQuery('');
                    onSubViewChange('details');
                  }}
                  className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-start hover:bg-slate-50"
                >
                  <span className="text-sm font-medium text-slate-900 min-w-0 flex-1">{s.name}</span>
                  <span className="text-xs text-slate-500 font-mono-num">
                    {s.count} {L('توريد', 'del.')} · {formatCurrency(s.total, currency)}
                  </span>
                  <span className={`text-xs font-bold font-mono-num w-36 text-end ${s.remaining > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {s.remaining > 0 ? `${L('متبقي', 'Due')} ${formatCurrency(s.remaining, currency)}` : L('مسدد', 'Settled')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {supplierSummary.length > 6 && (
            <div className="px-5 py-2.5 text-xs text-slate-500 border-t border-slate-100">
              {L(`و ${supplierSummary.length - 6} موردين آخرين في السجل التفصيلي`, `+${supplierSummary.length - 6} more in detailed records`)}
            </div>
          )}
        </div>
      )}

      <ViewDetailsButton
        lang={lang}
        count={supplyMetrics.length}
        onClick={() => {
          setSupplierFilter('');
          setSearchQuery('');
          onSubViewChange('details');
        }}
      />
        </>
      )}
    </div>
  );
}

function PaymentBadge({ lang, status }: { lang: Language; status: string }) {
  const label =
    status === 'Paid in Full'
      ? t(lang, 'paidInFull')
      : status === 'Partially Paid'
      ? t(lang, 'partiallyPaid')
      : t(lang, 'unpaid');
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap">
      {label}
    </span>
  );
}

function VarianceTable({
  lang,
  variances,
  boqItems,
}: {
  lang: Language;
  variances: ReturnType<typeof computeMaterialVariances>;
  boqItems: ProjectState['boqItems'];
}) {
  if (variances.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 bg-slate-100/60 border-b border-slate-200">
        <h2 className="text-sm font-bold text-slate-900">{t(lang, 'varianceMonitorTitle')}</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-start border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className={`${TH} text-start`}>{t(lang, 'boqItem')}</th>
              <th className={`${TH} text-start`}>{t(lang, 'material')}</th>
              <th className={`${TH} text-end`}>{t(lang, 'totalRequiredContract')}</th>
              <th className={`${TH} text-end`}>{t(lang, 'deliveredQty')}</th>
              <th className={`${TH} text-end`}>{t(lang, 'supplyPct')}</th>
              <th className={`${TH} text-end`}>{t(lang, 'workProgressPct')}</th>
              <th className={`${TH} text-end`}>{t(lang, 'excessQty')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {variances.map((v) => {
              const boq = boqItems.find((b) => b.id === v.boqItemId);
              const boqTitle = boq
                ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || v.itemCode
                : v.itemCode;
              const isNear = !v.isOverConsumed && v.materialSupplyPct > v.itemWorkProgressPct;
              const supplyTone = v.isOverConsumed
                ? 'text-red-700'
                : isNear
                ? 'text-violet-700'
                : 'text-emerald-700';
              return (
                <tr key={v.materialId} className="hover:bg-slate-50/70">
                  <td className={`${TD} min-w-[160px]`}>
                    <div className="font-semibold text-slate-900 leading-snug">{boqTitle}</div>
                    <div className="text-[10px] font-mono-num text-slate-400">{v.itemCode}</div>
                  </td>
                  <td className={`${TD} font-medium text-slate-900 min-w-[160px]`}>{v.materialName}</td>
                  <td className={`${TD} text-end font-mono-num text-slate-600 whitespace-nowrap`}>
                    {formatNumber(v.totalRequiredContractQty)} {v.unit}
                  </td>
                  <td className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap ${supplyTone}`}>
                    {formatNumber(v.cumulativeDeliveredQty)} {v.unit}
                  </td>
                  <td className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap ${supplyTone}`}>
                    {v.materialSupplyPct.toFixed(1)}%
                  </td>
                  <td className={`${TD} text-end font-mono-num text-slate-700 whitespace-nowrap`}>
                    {v.itemWorkProgressPct.toFixed(1)}%
                  </td>
                  <td
                    className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap ${
                      v.isOverConsumed ? 'text-red-700' : 'text-slate-400'
                    }`}
                  >
                    {v.isOverConsumed ? `${formatNumber(v.excessQty)} ${v.unit}` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
