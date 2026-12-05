import { ClipboardList, CreditCard, Eye, Package, Plus, Wrench } from 'lucide-react';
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
  ProcurementOrder,
  ProcurementRequest,
  ProjectState,
  SupplyDelivery,
} from '../types';
import {
  computeEquipmentRentalMetrics,
  computeMaterialPositions,
  computeMaterialVariances,
  computeSupplyMetrics,
  MaterialPosition,
  formatCurrency,
  formatNumber,
  formatUnitPrice,
  exclFromIncl,
  getPartnerVatRate,
  inclUnitPrice,
  lineAmounts,
  round2,
} from '../utils/calculations';
import { recallChoice, rememberChoice, todayLocal } from '../utils/date';
import { loadExcel } from '../utils/excelLazy';
import { computeSupplierPaymentImpactPreview } from '../utils/impactPreview';
import { EquipmentRentalsPanel } from './EquipmentRentalsPanel';
import { PartnerPicker } from './PartnerPicker';
import { QuickPartnerModal } from './QuickPartnerModal';
import {
  DetailsViewHeader,
  FocusedEntryView,
  HeaderAction,
  INPUT_CLS,
  LABEL_CLS,
  LedgerStatStrip,
  ProjectMeta,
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
import { PositionCard, PositionRow } from './ui/PositionCard';
import { computeReportEligibility } from '../utils/reportEligibility';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { buildSupplyDeliveryBrief } from '../utils/briefBuilders';
import { NumberInput } from './ui/NumberInput';
import { OrderForm, ProcurementDetails, ProcurementList, RequestForm } from './ProcurementPanel';
import { OrderReceiptForm } from './OrderReceiptForm';
import { computeProcurementPositions, isOrderOpen, openOrderLines, procurementPosition } from '../utils/procurement';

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
  onSaveRequest: (req: ProcurementRequest) => ProcurementRequest;
  onPrintRequest: (requestId: string, supplierName: string) => void;
  onIssueOrder: (requestId: string, order: Omit<ProcurementOrder, 'orderNo'>) => void;
  onPrintOrder: (requestId: string) => void;
  onCloseOrder: (requestId: string, date: string, note: string) => void;
  onCancelOrder: (requestId: string) => void;
  onDeleteRequest: (requestId: string) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onCreateModuleReport?: (kind: 'supply_ledger' | 'supply_variance', sourceTab: ActiveTab) => void;
  onOpenStudio?: (req: DocumentStudioRequest) => void;
  onExportReport?: () => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

type EntryState = { mode: 'new' } | { mode: 'edit'; id: string } | null;
type SupplySection = 'orders' | 'materials' | 'equipment';
type ProcView =
  | { kind: 'new'; materialId?: string }
  | { kind: 'revise'; id: string }
  | { kind: 'award'; id: string }
  | { kind: 'details'; id: string; printOpen?: boolean }
  | null;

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
  onSaveRequest,
  onPrintRequest,
  onIssueOrder,
  onPrintOrder,
  onCloseOrder,
  onCancelOrder,
  onDeleteRequest,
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
  const projectVat = state.projectInfo.vatRate ?? 0.15;
  const procurementPositions = useMemo(() => computeProcurementPositions(state), [state]);
  // Start where the work is: the requests/orders list while any is still open
  const [activeSection, setActiveSection] = useState<SupplySection>(() =>
    computeProcurementPositions(state).some((p) => p.stage === 'rfq' || isOrderOpen(p)) || state.supplyDeliveries.length === 0
      ? 'orders'
      : 'materials'
  );
  const [procView, setProcView] = useState<ProcView>(null);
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
  // The rental form takes the page like the other entry forms
  const [rentalEntryOpen, setRentalEntryOpen] = useState(false);
  const [rentalNewNonce, setRentalNewNonce] = useState(0);
  /** When set, the details view shows one material only (its own page). */
  const [materialFilter, setMaterialFilter] = useState('');
  const openMaterialDetails = (materialId: string) => {
    setMaterialFilter(materialId);
    setSearchQuery('');
    setSupplierFilter('');
    setStatusFilter('all');
    onSubViewChange('details');
  };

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
  /** Receipt against a purchase order */
  const [receiptOrderId, setReceiptOrderId] = useState('');
  const [receiptLineId, setReceiptLineId] = useState('');
  const [rejectedQty, setRejectedQty] = useState('');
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
    setActualUnitPrice(mat ? String(inclUnitPrice(mat.approvedUnitPriceExclVat, projectVat)) : '');
  };

  /** Pick an order line and load its material, price and supplier into the receipt form. */
  const pickOrderLine = (orderId: string, lineId?: string) => {
    const req = (state.procurementRequests ?? []).find((r) => r.id === orderId);
    if (!req?.order) return;
    const pos = procurementPosition(state, req);
    const line =
      pos.lines.find((l) => l.line.id === lineId) ?? pos.lines.find((l) => l.remainingQty > 0.0005) ?? pos.lines[0];
    setReceiptOrderId(orderId);
    setReceiptLineId(line?.line.id ?? '');
    setSelectedBoqId(line?.line.boqItemId ?? '');
    setSelectedMaterialId(line?.line.materialId ?? '');
    setActualUnitPrice(line?.line.unitPriceExclVat ? String(inclUnitPrice(line.line.unitPriceExclVat, projectVat)) : '');
    setDeliveredQty(line && line.remainingQty > 0 ? String(line.remainingQty) : '');
  };

  /** Receipts are recorded against an open purchase order; with none for the material, start a request. */
  const openReceipt = (orderId?: string, lineId?: string, materialId?: string) => {
    let target = orderId;
    let targetLine = lineId;
    if (!target) {
      const candidates = openOrderLines(state, materialId);
      if (candidates.length === 0) {
        if (materialId) {
          toast(
            L('لا يوجد أمر شراء مفتوح لهذه المادة. ابدأ بطلب عرض سعر.', 'There is no open purchase order for this material. Start with a request.'),
            { type: 'info' }
          );
          setActiveSection('orders');
          setProcView({ kind: 'new', materialId });
        }
        return;
      }
      const remembered = recallChoice('supply_order');
      const pick = candidates.find((c) => c.position.request.id === remembered) ?? candidates[0];
      target = pick.position.request.id;
      targetLine = pick.line.line.id;
    }
    pickOrderLine(target, targetLine);
    setDeliveryDate(todayLocal());
    setRejectedQty('');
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
    setReceiptOrderId(d.orderId ?? '');
    setReceiptLineId(d.orderLineId ?? '');
    setRejectedQty(d.rejectedQty ? String(d.rejectedQty) : '');
    setSelectedBoqId(d.boqItemId);
    setSelectedMaterialId(d.materialId);
    setDeliveryDate(d.date);
    setDeliveredQty(String(d.deliveredQty));
    setActualUnitPrice(String(inclUnitPrice(d.actualUnitPriceExclVat, projectVat)));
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
    if (initialAction.intent === 'record_supply') {
      if (initialAction.materialId && openOrderLines(state, initialAction.materialId).length === 0) {
        // Nothing ordered yet for this material: start with its request for quotation
        setActiveSection('orders');
        gate('create_request', () => setProcView({ kind: 'new', materialId: initialAction.materialId }));
      } else {
        setActiveSection('materials');
        gate('record_supply', () => openReceipt(undefined, undefined, initialAction.materialId));
      }
    } else if (initialAction.intent === 'open_orders') {
      setProcView(null);
      setActiveSection('orders');
      onSubViewChange('home');
    } else if (initialAction.intent === 'new_request') {
      setActiveSection('orders');
      onSubViewChange('home');
      gate('create_request', () => setProcView({ kind: 'new', materialId: initialAction.materialId }));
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
  const materialPositions = useMemo(() => computeMaterialPositions(state), [state]);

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
  // A new receipt against a purchase order: all of the order's materials in one save
  if (entry && entry.mode === 'new' && receiptOrderId) {
    return (
      <OrderReceiptForm
        key={receiptOrderId}
        lang={lang}
        state={state}
        orderId={receiptOrderId}
        onChangeOrder={(id) => pickOrderLine(id)}
        onAddDelivery={onAddDelivery}
        onBack={() => setEntry(null)}
        onDone={(summary, complete) => {
          rememberChoice('supply_order', receiptOrderId);
          toast(summary);
          setEntry(null);
          setActiveSection('orders');
          setProcView({ kind: 'details', id: receiptOrderId });
          void complete;
        }}
      />
    );
  }

  if (entry) {
    const isEdit = entry.mode === 'edit';
    const editing = isEdit ? state.supplyDeliveries.find((d) => d.id === entry.id) : undefined;
    const qtyNum = Number(deliveredQty) || 0;
    // Prices are typed VAT-inclusive; the net price is what is stored
    const priceIncl = Number(actualUnitPrice) || 0;
    const priceNum = priceIncl > 0 ? exclFromIncl(priceIncl, projectVat) : 0;
    const supplierVat = getPartnerVatRate(state, 'supplier', resolvedSupplier || defaultSupplier);
    const lineIncl = lineAmounts(qtyNum, priceNum, supplierVat).incl;
    const paidNum = Number(initialPaidAmount) || 0;

    // "Before" figures must not include the record being edited
    const baseState: ProjectState = isEdit
      ? { ...state, supplyDeliveries: state.supplyDeliveries.filter((d) => d.id !== entry.id) }
      : state;

    // Receipt against a purchase order: material, price and supplier come from the order
    const orderReq = receiptOrderId ? (state.procurementRequests ?? []).find((r) => r.id === receiptOrderId) : undefined;
    const order = orderReq?.order;
    const orderMode = Boolean(order);
    const orderPos = orderReq && order ? procurementPosition(baseState, orderReq) : undefined;
    const orderLinePos = orderPos?.lines.find((l) => l.line.id === receiptLineId);
    const lineRemaining = orderLinePos ? round2(Math.max(0, orderLinePos.orderedQty - orderLinePos.acceptedQty)) : 0;
    const rejectedNum = Number(rejectedQty) || 0;
    const openOrders = procurementPositions.filter((p) => isOrderOpen(p) || p.request.id === receiptOrderId);
    const entrySupplier = order ? order.supplierName : resolvedSupplier || defaultSupplier;


    // Position of the selected material now, and after the delivery being typed
    const beforePos = computeMaterialPositions(baseState).find((m) => m.material.id === selectedMaterialId);
    const typedDelivery: SupplyDelivery | null =
      activeMat && activeBoq && qtyNum > 0
        ? {
            id: '__typed__',
            date: deliveryDate,
            boqItemId: activeBoq.id,
            materialId: activeMat.id,
            deliveredQty: qtyNum,
            actualUnitPriceExclVat: priceNum,
            supplierName: entrySupplier,
            isAlternativeSupplier: useAltSupplier,
            paymentMethod,
            payments: isEdit
              ? editing?.payments ?? []
              : paidNum > 0
              ? [{ id: '__typed_pay__', date: deliveryDate, amountInclVat: paidNum, note: '' }]
              : [],
            notes: '',
          }
        : null;
    const afterPos = typedDelivery
      ? computeMaterialPositions({ ...baseState, supplyDeliveries: [...baseState.supplyDeliveries, typedDelivery] }).find(
          (m) => m.material.id === selectedMaterialId
        )
      : undefined;
    const unit = activeMat?.unit ?? '';
    const qtyText = (p?: MaterialPosition) =>
      p ? L(`${fmtQty(p.deliveredQty)} من ${fmtQty(p.requiredQty)} ${unit}`, `${fmtQty(p.deliveredQty)} of ${fmtQty(p.requiredQty)} ${unit}`) : '';
    const budgetText = (p?: MaterialPosition) =>
      p ? (p.budgetExclVat > 0 ? `${p.budgetUsedPct.toFixed(0)}%` : '—') : '';
    const supplyRows: PositionRow[] = beforePos
      ? [
          { label: L('عدد التوريدات', 'Deliveries'), now: String(beforePos.deliveries), after: afterPos ? String(afterPos.deliveries) : undefined },
          {
            label: L('الكمية الموردة', 'Delivered'),
            now: qtyText(beforePos),
            after: afterPos ? qtyText(afterPos) : undefined,
            tone: (afterPos ?? beforePos).isOverQty ? 'red' : 'default',
          },
          {
            label: L('الفواتير', 'Invoiced'),
            now: formatNumber(beforePos.invoicedInclVat),
            after: afterPos ? formatNumber(afterPos.invoicedInclVat) : undefined,
          },
          {
            label: L('المدفوع', 'Paid'),
            now: formatNumber(beforePos.paidInclVat),
            after: afterPos ? formatNumber(afterPos.paidInclVat) : undefined,
            tone: 'emerald',
          },
          {
            label: L('المستحق للمورد', 'Owed to supplier'),
            now: formatNumber(beforePos.remainingInclVat),
            after: afterPos ? formatNumber(afterPos.remainingInclVat) : undefined,
            tone: (afterPos ?? beforePos).remainingInclVat > 0.01 ? 'red' : 'emerald',
          },
          {
            label: beforePos.budgetExclVat > 0
              ? L(`من ميزانية المادة (${formatNumber(beforePos.budgetExclVat, 0)})`, `Of material budget (${formatNumber(beforePos.budgetExclVat, 0)})`)
              : L('من ميزانية المادة', 'Of material budget'),
            now: budgetText(beforePos),
            after: afterPos ? budgetText(afterPos) : undefined,
            tone: (afterPos ?? beforePos).isOverBudget ? 'red' : (afterPos ?? beforePos).budgetUsedPct >= 85 ? 'amber' : 'default',
          },
        ]
      : [];
    const supplyWarnings: string[] = [];
    if (afterPos && activeMat) {
      if (afterPos.isOverQty) {
        supplyWarnings.push(
          L(
            `الكمية تتجاوز احتياج البند بـ ${formatNumber(afterPos.deliveredQty - afterPos.requiredQty)} ${unit}.`,
            `Exceeds the item's need by ${formatNumber(afterPos.deliveredQty - afterPos.requiredQty)} ${unit}.`
          )
        );
      } else if (afterPos.isAheadOfProgress) {
        supplyWarnings.push(
          L(
            `التوريد ${afterPos.deliveredPct.toFixed(0)}% يسبق إنجاز البند ${afterPos.itemProgressPct.toFixed(0)}%.`,
            `Supply ${afterPos.deliveredPct.toFixed(0)}% is ahead of progress ${afterPos.itemProgressPct.toFixed(0)}%.`
          )
        );
      }
      if (activeMat.approvedUnitPriceExclVat > 0 && priceNum > activeMat.approvedUnitPriceExclVat + 0.005) {
        supplyWarnings.push(
          L(
            `سعر الوحدة ${formatUnitPrice(priceNum, projectVat)} أعلى من المعتمد ${formatUnitPrice(activeMat.approvedUnitPriceExclVat, projectVat)}.`,
            `Unit price ${formatUnitPrice(priceNum, projectVat)} is above the approved ${formatUnitPrice(activeMat.approvedUnitPriceExclVat, projectVat)}.`
          )
        );
      }
      if (afterPos.isOverBudget && !beforePos?.isOverBudget) {
        supplyWarnings.push(L('هذا التوريد يتجاوز ميزانية المادة.', 'This delivery exceeds the material budget.'));
      }
    }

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
      if (orderMode) {
        if (qtyNum < 0 || rejectedNum < 0 || qtyNum + rejectedNum <= 0) {
          setFormError(L('أدخل الكمية المقبولة أو التالفة.', 'Enter the accepted or rejected quantity.'));
          return;
        }
        if (qtyNum > lineRemaining + 0.0005) {
          setFormError(
            L(
              `الكمية المقبولة أكبر من المتبقي في أمر الشراء (${fmtQty(lineRemaining)} ${unit}).`,
              `Accepted quantity exceeds what remains on the order (${fmtQty(lineRemaining)} ${unit}).`
            )
          );
          return;
        }
      } else if (qtyNum <= 0) {
        setFormError(L('أدخل الكمية الموردة.', 'Enter the delivered quantity.'));
        return;
      }
      const dErr = dateProblem(
        state,
        deliveryDate,
        lang,
        order ? { date: order.date, labelAr: 'تاريخ أمر الشراء', labelEn: 'the order date' } : undefined
      );
      if (dErr) {
        setFormError(dErr);
        return;
      }
      if (!orderMode && useAltSupplier && !altSupplierName.trim()) {
        setFormError(L('اختر اسم المورد البديل.', 'Choose the alternative supplier.'));
        return;
      }
      if (!isEdit && paidNum > lineIncl + 0.005) {
        setFormError(L('المبلغ المدفوع أكبر من قيمة التوريد.', 'Paid amount exceeds the delivery value.'));
        return;
      }
      if (!entrySupplier) {
        setFormError(
          L(
            'هذه المادة بدون مورد. فعّل «مورد بديل» واختر المورد، أو أسند موردًا للمادة من جدول الكميات.',
            'This material has no supplier. Pick an alternative supplier, or assign one in the BOQ.'
          )
        );
        return;
      }
      const supplierName = entrySupplier;
      const plannedSupplier = activeMat?.assignedSupplierName || activeBoq?.primarySupplierName || '';
      const isAlt = orderMode ? Boolean(plannedSupplier) && plannedSupplier !== supplierName : useAltSupplier;
      const orderFields: Partial<SupplyDelivery> = orderMode
        ? { orderId: receiptOrderId, orderLineId: receiptLineId, rejectedQty: rejectedNum > 0 ? round2(rejectedNum) : undefined }
        : {};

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
          isAlternativeSupplier: isAlt,
          paymentMethod,
          notes: deliveryNotes.trim(),
          ...orderFields,
        });
        toast(L('تم حفظ تعديل الاستلام.', 'Receipt updated.'));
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
        isAlternativeSupplier: isAlt,
        paymentMethod,
        payments,
        notes: deliveryNotes.trim(),
        ...orderFields,
      });
      rememberChoice('supply_boq', selectedBoqId);
      rememberChoice('supply_mat', selectedMaterialId);
      const notice = L(
        `تم تسجيل استلام ${formatNumber(qtyNum)} ${unit} (${activeMat?.materialName ?? ''}) بقيمة ${formatCurrency(lineIncl, currency)}${rejectedNum > 0 ? ` ورفض ${formatNumber(rejectedNum)} ${unit} تالف يستبدله المورد` : ''}.`,
        `Received ${formatNumber(qtyNum)} ${unit} (${activeMat?.materialName ?? ''}) worth ${formatCurrency(lineIncl, currency)}${rejectedNum > 0 ? `; ${formatNumber(rejectedNum)} ${unit} rejected for replacement` : ''}.`
      );
      setInitialPaidAmount('');
      setDeliveryNotes('');
      setRejectedQty('');
      if (orderMode && orderPos && order) {
        rememberChoice('supply_order', receiptOrderId);
        // Move to the next material still expected on this order; when none is left the order is complete
        if (qtyNum >= lineRemaining - 0.0005) {
          const next = orderPos.lines.find((l) => l.line.id !== receiptLineId && l.remainingQty > 0.0005);
          if (!next) {
            toast(`${notice} ${L(`اكتمل استلام أمر الشراء ${order.orderNo}.`, `Order ${order.orderNo} is fully received.`)}`);
            setEntry(null);
            setSavedNotice(null);
            setActiveSection('orders');
            setProcView({ kind: 'details', id: receiptOrderId });
            return;
          }
          pickOrderLine(receiptOrderId, next.line.id);
        } else {
          setDeliveredQty(String(round2(lineRemaining - qtyNum)));
        }
        setSavedNotice(notice);
        return;
      }
      setSavedNotice(notice);
      setDeliveredQty('');
    };

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل استلام', 'Edit receipt') : orderMode ? L('تسجيل استلام', 'Record receipt') : t(lang, 'recordDelivery')}
        subtitle={
          order
            ? `${order.orderNo} · ${activeMat?.materialName ?? ''}`
            : activeBoq
            ? `${activeBoq.itemCode} · ${activeMat?.materialName ?? ''}`
            : undefined
        }
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={
          activeMat && activeBoq ? (
            <PositionCard
              lang={lang}
              title={activeMat.materialName}
              subtitle={`${activeBoq.itemCode} · ${entrySupplier || '—'}`}
              rows={supplyRows}
              warnings={supplyWarnings}
              onDetails={() => {
                close();
                openMaterialDetails(activeMat.id);
              }}
            />
          ) : undefined
        }
      >
        <form onSubmit={submit} className="p-6 space-y-5" noValidate>
          {orderMode && order ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={LABEL_CLS}>{L('أمر الشراء', 'Purchase order')}</label>
                  <select
                    value={receiptOrderId}
                    disabled={isEdit}
                    onChange={(e) => pickOrderLine(e.target.value)}
                    className={INPUT_CLS}
                  >
                    {openOrders.map((p) => (
                      <option key={p.request.id} value={p.request.id}>
                        {p.request.order?.orderNo} — {p.request.order?.supplierName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>{t(lang, 'material')}</label>
                  <select
                    value={receiptLineId}
                    disabled={isEdit}
                    onChange={(e) => pickOrderLine(receiptOrderId, e.target.value)}
                    className={INPUT_CLS}
                  >
                    {(orderPos?.lines ?? [])
                      .filter((l) => l.line.id === receiptLineId || l.orderedQty - l.acceptedQty > 0.0005)
                      .map((l) => (
                        <option key={l.line.id} value={l.line.id}>
                          {l.materialName} ({l.unit})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="text-xs text-slate-600 flex flex-wrap gap-x-5 gap-y-1">
                <span>
                  {L('المورد', 'Supplier')}: <span className="font-semibold text-slate-900">{order.supplierName}</span>
                </span>
                <span>
                  {L('سعر الوحدة', 'Unit price incl. VAT')}:{' '}
                  <span className="font-mono-num font-semibold text-slate-900">{formatUnitPrice(priceNum, projectVat)}</span>
                </span>
                {orderLinePos && (
                  <span>
                    {L('المتبقي في الأمر', 'Left on order')}:{' '}
                    <span className="font-mono-num font-semibold text-slate-900">
                      {fmtQty(lineRemaining)} {unit}
                    </span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={LABEL_CLS}>{L('تاريخ الاستلام', 'Receipt date')}</label>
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
                    {L('الكمية المقبولة', 'Accepted qty')} {unit ? `(${unit})` : ''}
                  </label>
                  <NumberInput
                    autoFocus
                    value={deliveredQty}
                    onChange={(e) => setDeliveredQty(e.target.value)}
                    className={`${INPUT_CLS} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>
                    {L('الكمية المرفوضة', 'Rejected as damaged')} {unit ? `(${unit})` : ''}
                  </label>
                  <NumberInput
                    value={rejectedQty}
                    onChange={(e) => setRejectedQty(e.target.value)}
                    className={`${INPUT_CLS} font-mono-num`}
                  />
                  {rejectedNum > 0 && (
                    <p className="mt-1 text-[11px] text-slate-500">{L('لا يُحتسب، ويبقى على المورد استبداله.', 'Not charged; the supplier replaces it.')}</p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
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
                  if (mat) setActualUnitPrice(String(inclUnitPrice(mat.approvedUnitPriceExclVat, projectVat)));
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
              <NumberInput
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
              <NumberInput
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
                  {L('أعلى من السعر المعتمد', 'Above approved price')} ({formatUnitPrice(activeMat.approvedUnitPriceExclVat, projectVat)})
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
          </div>

            </>
          )}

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
                <label className={LABEL_CLS}>
                  {L('المدفوع الآن', 'Paid now')}
                </label>
                <div className="flex items-center gap-1.5">
                  <NumberInput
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
                  <NumberInput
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
              {L('دفعات الفاتورة', 'Payments on this invoice')} ({ledgerMetric.delivery.payments.length})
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
    <HeaderAction
      icon={Plus}
      tone="primary"
      onClick={() => gate('record_supply', () => openReceipt())}
      label={L('تسجيل استلام', 'Record receipt')}
    />
  );
  const newRequestButton = (
    <HeaderAction
      icon={Plus}
      tone="primary"
      onClick={() => gate('create_request', () => setProcView({ kind: 'new' }))}
      label={L('طلب عرض سعر جديد', 'New request')}
    />
  );

  // =====================================================================
  // REQUESTS FOR QUOTATION & SUPPLY ORDERS
  // =====================================================================
  if (procView) {
    const back = () => setProcView(null);
    const reqOf = (id: string) => (state.procurementRequests ?? []).find((r) => r.id === id);
    if (procView.kind === 'new' || procView.kind === 'revise') {
      const req = procView.kind === 'revise' ? reqOf(procView.id) : undefined;
      return (
        <RequestForm
          key={procView.kind === 'revise' ? `rev-${procView.id}` : `new-${procView.materialId ?? ''}`}
          lang={lang}
          state={state}
          request={req}
          prefillMaterialId={procView.kind === 'new' ? procView.materialId : undefined}
          onBack={() => (req ? setProcView({ kind: 'details', id: req.id }) : back())}
          onSave={(r) => {
            const saved = onSaveRequest(r);
            toast(
              req
                ? L(`حُفظ التعديل ${saved.revision} على الطلب ${saved.requestNo}.`, `Revision ${saved.revision} saved on ${saved.requestNo}.`)
                : L(`تم إنشاء الطلب ${saved.requestNo}. اختر المورد لطباعته.`, `Request ${saved.requestNo} created. Choose a supplier to print it.`)
            );
            // Next step: print it for a supplier
            setProcView({ kind: 'details', id: saved.id, printOpen: true });
          }}
        />
      );
    }
    const req = reqOf(procView.id);
    if (!req) {
      setTimeout(back, 0);
      return null;
    }
    if (procView.kind === 'award') {
      return (
        <OrderForm
          key={`award-${req.id}`}
          lang={lang}
          state={state}
          request={req}
          onSavePartner={onSavePartner}
          onBack={() => setProcView({ kind: 'details', id: req.id })}
          onIssue={(o) => {
            onIssueOrder(req.id, o);
            setProcView({ kind: 'details', id: req.id });
          }}
        />
      );
    }
    const position = procurementPosition(state, req);
    return (
      <ProcurementDetails
        key={`${req.id}-${procView.printOpen ? 'p' : ''}`}
        lang={lang}
        state={state}
        position={position}
        printOpenInitially={procView.printOpen}
        onBack={back}
        onRevise={() => setProcView({ kind: 'revise', id: req.id })}
        onAward={() => setProcView({ kind: 'award', id: req.id })}
        onReceive={(lineId) => openReceipt(req.id, lineId)}
        onPrintRequest={(name) => onPrintRequest(req.id, name)}
        onPrintOrder={() => onPrintOrder(req.id)}
        onCloseOrder={(d, n) => onCloseOrder(req.id, d, n)}
        onCancelOrder={() => onCancelOrder(req.id)}
        onDelete={() => {
          onDeleteRequest(req.id);
          back();
        }}
        onSavePartner={onSavePartner}
      />
    );
  }

  // =====================================================================
  // DETAILS: full history, filters, edit, export, print
  // =====================================================================
  if (subView === 'details') {
    const q = searchQuery.trim().toLowerCase();
    const focusPos = materialFilter ? materialPositions.find((m) => m.material.id === materialFilter) : undefined;
    const filtered = supplyMetrics.filter((sm) => {
      if (materialFilter && sm.delivery.materialId !== materialFilter) return false;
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
          title={`${focusPos ? focusPos.material.materialName : t(lang, 'supplyTitle')} — ${lang === 'ar' ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn}`}
          subtitle={`${state.projectInfo.quotationRef}${focusPos ? ` · ${focusPos.boqItem.itemCode}` : ''}${dateFrom || dateTo ? ` · ${dateFrom || '…'} → ${dateTo || '…'}` : ''}${supplierFilter ? ` · ${supplierFilter}` : ''}`}
        />
        <DetailsViewHeader
          lang={lang}
          title={focusPos ? focusPos.material.materialName : L('سجل التوريدات', 'Supply Ledger')}
          subtitle={focusPos ? `${focusPos.boqItem.itemCode} · ${focusPos.supplierName || '—'}` : undefined}
          onBack={() => {
            setMaterialFilter('');
            onSubViewChange('home');
          }}
          actions={<ExportPrintButtons lang={lang} onExport={handleExport} />}
          primary={
            focusPos ? (
              <HeaderAction
                icon={Plus}
                tone="primary"
                onClick={() => gate('record_supply', () => openReceipt(undefined, undefined, focusPos.material.id))}
                label={L('تسجيل استلام', 'Record receipt')}
              />
            ) : (
              recordButton
            )
          }
        />

        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {!focusPos && (
              <>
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
              </>
            )}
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

        {focusPos ? (
          <div className="max-w-xl">
            <PositionCard
              lang={lang}
              title={L('ملخص المادة', 'Material summary')}
              rows={[
                { label: L('عدد التوريدات', 'Deliveries'), now: String(focusPos.deliveries) },
                {
                  label: L('الكمية الموردة', 'Delivered'),
                  now: L(
                    `${fmtQty(focusPos.deliveredQty)} من ${fmtQty(focusPos.requiredQty)} ${focusPos.material.unit}`,
                    `${fmtQty(focusPos.deliveredQty)} of ${fmtQty(focusPos.requiredQty)} ${focusPos.material.unit}`
                  ),
                  tone: focusPos.isOverQty ? 'red' : 'default',
                },
                { label: L('الفواتير', 'Invoiced'), now: formatNumber(focusPos.invoicedInclVat) },
                { label: L('المدفوع', 'Paid'), now: formatNumber(focusPos.paidInclVat), tone: 'emerald' },
                {
                  label: L('المستحق للمورد', 'Owed to supplier'),
                  now: formatNumber(focusPos.remainingInclVat),
                  tone: focusPos.remainingInclVat > 0.01 ? 'red' : 'emerald',
                },
                {
                  label: L('من ميزانية المادة', 'Of material budget (excl. VAT)'),
                  now:
                    focusPos.budgetExclVat > 0
                      ? L(
                          `${focusPos.budgetUsedPct.toFixed(0)}% · ${formatNumber(focusPos.invoicedExclVat, 0)} من ${formatNumber(focusPos.budgetExclVat, 0)}`,
                          `${focusPos.budgetUsedPct.toFixed(0)}% · ${formatNumber(focusPos.invoicedExclVat, 0)} of ${formatNumber(focusPos.budgetExclVat, 0)}`
                        )
                      : '—',
                  tone: focusPos.isOverBudget ? 'red' : 'default',
                },
              ]}
            />
          </div>
        ) : (
        <LedgerStatStrip
          items={[
            { label: L(`القيمة (${filtered.length} توريد)`, `Value (${filtered.length})`), value: formatCurrency(fTotal, currency) },
            { label: t(lang, 'totalPaidToSuppliers'), value: formatCurrency(fPaid, currency), tone: 'emerald' },
            { label: t(lang, 'totalRemainingSuppliers'), value: formatCurrency(fRemain, currency), tone: fRemain > 0 ? 'red' : 'emerald' },
          ]}
        />
        )}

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
                        {sm.delivery.orderId && (
                          <button
                            type="button"
                            onClick={() => {
                              onSubViewChange('home');
                              setActiveSection('orders');
                              setProcView({ kind: 'details', id: sm.delivery.orderId! });
                            }}
                            className="no-print text-[11px] font-mono-num text-teal-800 hover:text-teal-950"
                          >
                            {(state.procurementRequests ?? []).find((r) => r.id === sm.delivery.orderId)?.order?.orderNo}
                          </button>
                        )}
                      </td>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                        {formatNumber(sm.delivery.deliveredQty)} {sm.material?.unit}
                        {(sm.delivery.rejectedQty ?? 0) > 0 && (
                          <div className="text-[11px] text-red-700">
                            {L(`مرفوض ${formatNumber(sm.delivery.rejectedQty!)}`, `${formatNumber(sm.delivery.rejectedQty!)} rejected`)}
                          </div>
                        )}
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

        {!focusPos && <VarianceTable lang={lang} variances={variances} boqItems={state.boqItems} />}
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
      {!(activeSection === 'equipment' && rentalEntryOpen) && (
      <SectionHeader
        title={t(lang, 'supplyTitle')}
        meta={<ProjectMeta quotationRef={state.projectInfo.quotationRef} clientName={state.projectInfo.clientName} />}
        primary={
          activeSection === 'orders' ? (
            newRequestButton
          ) : activeSection === 'materials' ? (
            recordButton
          ) : (
            <HeaderAction icon={Plus} tone="primary" onClick={() => setRentalNewNonce((n) => n + 1)} label={L('تأجير معدة', 'Rent equipment')} />
          )
        }
        reports={
          (onCreateModuleReport || onOpenStudio) && (() => {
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
                          label: L('تقرير المواد والمعدات', 'Materials & Equipment Report'),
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
                          label: L('كشف حساب مورد', 'Supplier Statement'),
                          disabled: !elig.supplierStatement.available,
                          onSelect: () => onOpenStudio({ kind: 'supplier_statement', sourceTab: 'supply' }),
                        },
                      ]
                    : []),
                ]}
              />
            );
          })()
        }
        tabs={[
          {
            id: 'orders',
            label: L('المشتريات', 'Requests & Orders'),
            icon: ClipboardList,
            count: procurementPositions.filter((p) => p.stage === 'rfq' || isOrderOpen(p)).length || procurementPositions.length,
          },
          { id: 'materials', label: L('استلام المواد', 'Materials Received'), icon: Package, count: supplyMetrics.length },
          {
            id: 'equipment',
            label: L('تأجير المعدات', 'Equipment Rentals'),
            icon: Wrench,
            count: `${rentalMetrics.length}${activeRentalsCount > 0 ? ` · ${activeRentalsCount} ${L('بالموقع', 'on site')}` : ''}`,
          },
        ]}
        activeTab={activeSection}
        onTabChange={(id) => setActiveSection(id as SupplySection)}
      />
      )}

      {activeSection === 'orders' ? (
        <ProcurementList
          lang={lang}
          state={state}
          positions={procurementPositions}
          onOpen={(id) => setProcView({ kind: 'details', id })}
          onNew={() => gate('create_request', () => setProcView({ kind: 'new' }))}
          onAward={(id) => setProcView({ kind: 'award', id })}
          onReceive={(id) => openReceipt(id)}
        />
      ) : activeSection === 'equipment' ? (
        <EquipmentRentalsPanel
          newNonce={rentalNewNonce}
          onEntryOpenChange={setRentalEntryOpen}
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
        ]}
      />

      <MaterialsTable lang={lang} positions={materialPositions} onOpen={openMaterialDetails} />

      <ViewDetailsButton
        lang={lang}
        count={supplyMetrics.length}
        onClick={() => {
          setMaterialFilter('');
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

/** One line per material: how often it was supplied, money in/out, and its budget share. */
function MaterialsTable({
  lang,
  positions,
  onOpen,
}: {
  lang: Language;
  positions: MaterialPosition[];
  onOpen: (materialId: string) => void;
}) {
  const ar = lang === 'ar';
  if (positions.length === 0) return null;
  const sorted = [...positions].sort(
    (a, b) => b.remainingInclVat - a.remainingInclVat || b.invoicedInclVat - a.invoicedInclVat
  );
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-start border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className={`${TH} text-start`}>{ar ? 'المادة' : 'Material'}</th>
              <th className={`${TH} text-end`}>{ar ? 'التوريدات' : 'Deliveries'}</th>
              <th className={`${TH} text-end`}>{ar ? 'الكمية' : 'Quantity'}</th>
              <th className={`${TH} text-end`}>{ar ? 'الفواتير' : 'Invoiced'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المدفوع' : 'Paid'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المستحق' : 'Owed'}</th>
              <th className={`${TH} text-end`}>{ar ? 'من الميزانية' : 'Of budget'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.map((p) => (
              <tr key={p.material.id} onClick={() => onOpen(p.material.id)} className="cursor-pointer hover:bg-slate-50/70">
                <td className={`${TD} min-w-[200px]`}>
                  <div className="font-medium text-slate-900 leading-snug">{p.material.materialName}</div>
                  <div className="text-xs text-slate-500">
                    <span className="font-mono-num">{p.boqItem.itemCode}</span>
                    {p.supplierName ? ` · ${p.supplierName}` : ''}
                  </div>
                </td>
                <td className={`${TD} text-end font-mono-num`}>{p.deliveries || '—'}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap ${p.isOverQty || p.isAheadOfProgress ? 'text-red-700 font-semibold' : 'text-slate-700'}`}>
                  {ar
                    ? `${fmtQty(p.deliveredQty)} من ${fmtQty(p.requiredQty)} ${p.material.unit}`
                    : `${fmtQty(p.deliveredQty)} of ${fmtQty(p.requiredQty)} ${p.material.unit}`}
                  {p.isAheadOfProgress && !p.isOverQty && (
                    <div className="text-[11px] font-medium">{ar ? `يسبق الإنجاز (${p.itemProgressPct.toFixed(0)}%)` : `Ahead of progress (${p.itemProgressPct.toFixed(0)}%)`}</div>
                  )}
                </td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{formatNumber(p.invoicedInclVat)}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap text-emerald-700`}>{formatNumber(p.paidInclVat)}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap font-semibold ${p.remainingInclVat > 0.01 ? 'text-red-700' : 'text-slate-400'}`}>
                  {p.remainingInclVat > 0.01 ? formatNumber(p.remainingInclVat) : '—'}
                </td>
                <td className={`${TD} text-end whitespace-nowrap`}>
                  <div className={`font-mono-num font-semibold ${p.isOverBudget ? 'text-red-700' : p.budgetUsedPct >= 85 ? 'text-amber-700' : 'text-slate-700'}`}>
                    {p.budgetExclVat > 0 ? `${p.budgetUsedPct.toFixed(0)}%` : '—'}
                  </div>
                  <div className="mt-1 h-1 w-20 ms-auto bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${p.isOverBudget ? 'bg-red-600' : p.budgetUsedPct >= 85 ? 'bg-amber-500' : 'bg-teal-600'}`}
                      style={{ width: `${Math.min(100, p.budgetUsedPct)}%` }}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Quantities without trailing zeros: 810 instead of 810.00. */
const fmtQty = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);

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
        <h2 className="t-section">{t(lang, 'varianceMonitorTitle')}</h2>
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
