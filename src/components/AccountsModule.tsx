import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  FileSpreadsheet,
  FileText,
  HardHat,
  PackageCheck,
  Plus,
  Search,
  Pencil,
  Trash2,
  User,
  Wallet,
  Wrench,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  ActiveTab,
  AlertActionTarget,
  ClientReceipt,
  DocumentStudioRequest,
  Language,
  PartnerEntityType,
  PartnerProfile,
  PartnerRole,
  PaymentInstallment,
  ProjectState,
  SubcontractorPayment,
} from '../types';
import {
  computeEquipmentRentalMetrics,
  computeSupplyMetrics,
  formatCurrency,
  formatNumber,
  getMeasurementPayable,
  getPartnerVatRate,
  getSubcontractorPayableFactor,
  getSubcontractorRateForItem,
  round2,
} from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { loadExcel } from '../utils/excelLazy';
import {
  computeContractorPaymentImpactPreview,
  computeSupplierPaymentImpactPreview,
} from '../utils/impactPreview';
import { findPartnerProfile, formatPartnerSummary, getProjectPartnerNames } from '../utils/partners';
import { FocusedEntryView, INPUT_CLS, LABEL_CLS, LedgerStatStrip, SectionHeader } from './ui/ArchitecturalKit';
import { FieldError } from './ui/DataBits';
import { useFeedback } from './ui/Feedback';
import { dateProblem } from '../utils/workflowRules';
import { useWorkflowGate } from './ui/WorkflowGate';
import { computeReportEligibility } from '../utils/reportEligibility';
import {
  computeClientCollectionsSummary,
  computeContractorSettlementSummary,
  formatInstallmentLabel,
  splitOwnerReceipt,
} from '../utils/settlementLedger';
import { ImpactPreviewCard } from './ui/ImpactPreviewCard';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { QuickPartnerModal } from './QuickPartnerModal';

interface AccountsModuleProps {
  state: ProjectState;
  lang: Language;
  onAddSubcontractorPayment: (payment: SubcontractorPayment) => void;
  onUpdateSubcontractorPayment: (payment: SubcontractorPayment) => void;
  onDeleteSubcontractorPayment: (id: string) => void;
  onAddSupplyPayment: (deliveryId: string, payment: PaymentInstallment) => void;
  onUpdateSupplyPayment: (deliveryId: string, payment: PaymentInstallment) => void;
  onAddSupplierLumpPayment: (supplierName: string, amountInclVat: number, date: string, note: string) => boolean;
  onDeleteSupplyPayment: (deliveryId: string, paymentId: string) => void;
  onAddClientReceipt: (receipt: ClientReceipt) => void;
  onUpdateClientReceipt: (receipt: ClientReceipt) => void;
  onDeleteClientReceipt: (id: string) => void;
  onSavePartner: (partner: PartnerProfile) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onCreateModuleReport?: (kind: 'accounts_summary', sourceTab: ActiveTab) => void;
  onOpenStudio?: (req: DocumentStudioRequest) => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

interface SubcontractorAssignedItemRow {
  boqItemId: string;
  itemCode: string;
  description: string;
  unit: string;
  allocatedQty: number;
  unitRateExclVat: number;
  assignedExclVat: number;
  assignedInclVat: number;
  executedQty: number;
  earnedExclVat: number;
  earnedInclVat: number;
  paidInclVat: number;
  remainingInclVat: number;
}

interface SubcontractorAccountSummary {
  name: string;
  assignedItems: SubcontractorAssignedItemRow[];
  assignedExclVat: number;
  assignedInclVat: number;
  earnedExclVat: number;
  earnedInclVat: number;
  paidInclVat: number;
  unallocatedPaidInclVat: number;
  /** Withheld until handover (0 once released) */
  retentionInclVat: number;
  netBalanceDueInclVat: number;
  measurementsCount: number;
  paymentsCount: number;
}

interface SupplierAccountSummary {
  name: string;
  deliveriesCount: number;
  rentalsCount: number;
  assignedMaterialsCount: number;
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
  paidInclVat: number;
  netBalanceDueInclVat: number;
}

export function AccountsModule({
  state,
  lang,
  onAddSubcontractorPayment,
  onUpdateSubcontractorPayment,
  onDeleteSubcontractorPayment,
  onAddSupplyPayment,
  onUpdateSupplyPayment,
  onAddSupplierLumpPayment,
  onDeleteSupplyPayment,
  onAddClientReceipt,
  onUpdateClientReceipt,
  onDeleteClientReceipt,
  onSavePartner,
  onNavigate,
  onCreateModuleReport,
  onOpenStudio,
  initialAction,
  onConsumeAction,
}: AccountsModuleProps) {
  const currency = state.projectInfo.currency || 'SAR';
  const { confirm, toast } = useFeedback();
  const gate = useWorkflowGate();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  const [accountType, setAccountType] = useState<'subcontractors' | 'suppliers' | 'client'>('subcontractors');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartyName, setSelectedPartyName] = useState<string | null>(null);
  const [quickPartnerRole, setQuickPartnerRole] = useState<PartnerRole | null>(null);

  // Edit Partner Details Modal
  const [editPartnerModal, setEditPartnerModal] = useState<{
    role: PartnerRole;
    name: string;
    id: string;
    entityType: PartnerEntityType;
    nationalId: string;
    mobile: string;
    crNumber: string;
    contactPersonName: string;
    contactPersonPhone: string;
    vatRegistered: boolean;
  } | null>(null);

  const [editingSubPaymentId, setEditingSubPaymentId] = useState<string | null>(null);
  const [editingSupPaymentId, setEditingSupPaymentId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Lump-sum ("on account") supplier payment
  const [lumpSupplier, setLumpSupplier] = useState<string | null>(null);
  const [lumpDate, setLumpDate] = useState(todayLocal());
  const [lumpAmount, setLumpAmount] = useState('');
  const [lumpNote, setLumpNote] = useState('');

  // Subcontractor Payment Modal
  const [subPayModalOpen, setSubPayModalOpen] = useState(false);
  const [subPayContractor, setSubPayContractor] = useState('');
  const [subPayPhase, setSubPayPhase] = useState('');
  const [subPayBoqId, setSubPayBoqId] = useState('');
  const [subPayDate, setSubPayDate] = useState(todayLocal());
  const [subPayAmount, setSubPayAmount] = useState<number>(0);
  const [subPayNote, setSubPayNote] = useState('');

  // Client Collection / Receipt Modal
  const [clientReceiptModalOpen, setClientReceiptModalOpen] = useState(false);
  const [editingClientReceiptId, setEditingClientReceiptId] = useState<string | null>(null);
  const [clientReceiptPhase, setClientReceiptPhase] = useState('');
  const [clientReceiptDate, setClientReceiptDate] = useState(todayLocal());
  const [clientReceiptAmount, setClientReceiptAmount] = useState<number>(0);
  const [clientReceiptNote, setClientReceiptNote] = useState('');

  // Supplier Invoice Payment Modal
  const [supPayDeliveryId, setSupPayDeliveryId] = useState<string | null>(null);
  const [supPayDate, setSupPayDate] = useState(todayLocal());
  const [supPayAmount, setSupPayAmount] = useState<number>(0);
  const [supPayNote, setSupPayNote] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);

  // Ledgers read newest first by date, whatever order the entries were typed in
  const byDateDesc = <T extends { date: string; serialNo?: string }>(list: T[]) =>
    [...list].sort((a, b) => b.date.localeCompare(a.date) || (b.serialNo ?? '').localeCompare(a.serialNo ?? ''));
  const subcontractorPayments = useMemo(() => byDateDesc(state.subcontractorPayments ?? []), [state.subcontractorPayments]);
  const clientReceipts = useMemo(() => byDateDesc(state.clientReceipts ?? []), [state.clientReceipts]);
  const clientSummary = useMemo(() => computeClientCollectionsSummary(state), [state]);
  const supplyMetrics = useMemo(() => computeSupplyMetrics(state), [state]);
  const rentalMetrics = useMemo(() => computeEquipmentRentalMetrics(state), [state]);

  // Aggregate project-scoped Subcontractors only (does not leak global company directory)
  const subcontractorAccounts = useMemo<SubcontractorAccountSummary[]>(() => {
    const names = getProjectPartnerNames(state, 'subcontractor');

    const accounts: SubcontractorAccountSummary[] = [];

    for (const name of names) {
      const assignedItems: SubcontractorAssignedItemRow[] = [];

      for (const boq of state.boqItems) {
        const desc = lang === 'ar' ? boq.descriptionAr : boq.descriptionEn;
        const itemMeasurements = state.progressMeasurements.filter(
          (pm) => pm.boqItemId === boq.id && pm.subcontractorName === name
        );
        const executedQty = round2(
          itemMeasurements.reduce((s, pm) => s + pm.newlyExecutedQty, 0)
        );

        let allocatedQty = 0;
        let unitRateExclVat = boq.laborUnitRate;
        let isAssignedToBoq = false;

        if (boq.laborSplits && boq.laborSplits.length > 0) {
          const matchingSplits = boq.laborSplits.filter(
            (sp) => sp.subcontractorName.trim() === name
          );
          if (matchingSplits.length > 0) {
            isAssignedToBoq = true;
            allocatedQty = round2(
              matchingSplits.reduce((s, sp) => s + sp.allocatedQty, 0)
            );
            const totalSplitCost = matchingSplits.reduce(
              (s, sp) => s + sp.allocatedQty * sp.laborUnitRate,
              0
            );
            unitRateExclVat =
              allocatedQty > 0
                ? round2(totalSplitCost / allocatedQty)
                : matchingSplits[0].laborUnitRate;
          }
        } else if (boq.laborSubcontractorName.trim() === name) {
          isAssignedToBoq = true;
          allocatedQty = boq.contractQty;
          unitRateExclVat = boq.laborUnitRate;
        }

        const itemPaidInclVat = round2(
          subcontractorPayments
            .filter((p) => p.subcontractorName === name && p.boqItemId === boq.id)
            .reduce((s, p) => s + p.amountInclVat, 0)
        );

        if (isAssignedToBoq || executedQty > 0 || itemPaidInclVat > 0) {
          const effectiveRate = getSubcontractorRateForItem(boq, name);
          const partyVat = getPartnerVatRate(state, 'subcontractor', name);
          const assignedExclVat = round2(allocatedQty * unitRateExclVat);
          const assignedInclVat = round2(assignedExclVat * (1 + partyVat));
          const earnedExclVat = round2(executedQty * effectiveRate);
          const earnedInclVat = round2(earnedExclVat * (1 + partyVat));
          const remainingInclVat = round2(earnedInclVat * getSubcontractorPayableFactor(state) - itemPaidInclVat);

          assignedItems.push({
            boqItemId: boq.id,
            itemCode: boq.itemCode,
            description: desc,
            unit: boq.unit,
            allocatedQty,
            unitRateExclVat: effectiveRate,
            assignedExclVat,
            assignedInclVat,
            executedQty,
            earnedExclVat,
            earnedInclVat,
            paidInclVat: itemPaidInclVat,
            remainingInclVat,
          });
        }
      }

      const assignedExclVat = round2(
        assignedItems.reduce((s, r) => s + r.assignedExclVat, 0)
      );
      const assignedInclVat = round2(
        assignedItems.reduce((s, r) => s + r.assignedInclVat, 0)
      );
      const earnedExclVat = round2(
        assignedItems.reduce((s, r) => s + r.earnedExclVat, 0)
      );
      const earnedInclVat = round2(
        assignedItems.reduce((s, r) => s + r.earnedInclVat, 0)
      );

      const payments = subcontractorPayments.filter((p) => p.subcontractorName === name);
      const paidInclVat = round2(payments.reduce((s, p) => s + p.amountInclVat, 0));
      const allocatedPaidInclVat = round2(
        assignedItems.reduce((s, r) => s + r.paidInclVat, 0)
      );
      const unallocatedPaidInclVat = round2(paidInclVat - allocatedPaidInclVat);
      const retentionInclVat = round2(earnedInclVat * (1 - getSubcontractorPayableFactor(state)));
      const netBalanceDueInclVat = round2(earnedInclVat - retentionInclVat - paidInclVat);
      const measurementsCount = state.progressMeasurements.filter(
        (pm) => pm.subcontractorName === name
      ).length;

      accounts.push({
        name,
        assignedItems,
        assignedExclVat,
        assignedInclVat,
        earnedExclVat,
        earnedInclVat,
        paidInclVat,
        unallocatedPaidInclVat,
        retentionInclVat,
        netBalanceDueInclVat,
        measurementsCount,
        paymentsCount: payments.length,
      });
    }

    return accounts.sort((a, b) => b.netBalanceDueInclVat - a.netBalanceDueInclVat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.projectPartnerNames, state.partners, state.boqItems, state.progressMeasurements, subcontractorPayments, lang]);

  // Aggregate project-scoped Suppliers & Equipment Lessors only
  const supplierAccounts = useMemo<SupplierAccountSummary[]>(() => {
    const names = getProjectPartnerNames(state, 'supplier');

    const accounts: SupplierAccountSummary[] = [];
    for (const name of names) {
      const deliveries = supplyMetrics.filter((sm) => sm.delivery.supplierName === name);
      const rentals = rentalMetrics.filter((rm) => rm.rental.lessorName === name);
      const assignedMaterialsCount = state.materialRecipes.filter((m) => {
        const boq = state.boqItems.find((b) => b.id === m.boqItemId);
        if (!boq || boq.scopeType === 'Labor Only') return false;
        const effectiveSupplier = m.assignedSupplierName || boq.primarySupplierName;
        return effectiveSupplier === name;
      }).length;

      const totalExclVat = round2(
        deliveries.reduce((s, d) => s + d.totalExclVat, 0) +
          rentals.reduce((s, r) => s + r.totalExclVat, 0)
      );
      const totalVat = round2(
        deliveries.reduce((s, d) => s + d.vatAmount, 0) +
          rentals.reduce((s, r) => s + r.vatAmount, 0)
      );
      const totalInclVat = round2(
        deliveries.reduce((s, d) => s + d.totalInclVat, 0) +
          rentals.reduce((s, r) => s + r.totalInclVat, 0)
      );
      const paidInclVat = round2(
        deliveries.reduce((s, d) => s + d.paidAmountInclVat, 0) +
          rentals.reduce((s, r) => s + r.paidAmountInclVat, 0)
      );
      const netBalanceDueInclVat = round2(totalInclVat - paidInclVat);

      accounts.push({
        name,
        deliveriesCount: deliveries.length,
        rentalsCount: rentals.length,
        assignedMaterialsCount,
        totalExclVat,
        totalVat,
        totalInclVat,
        paidInclVat,
        netBalanceDueInclVat,
      });
    }

    return accounts.sort((a, b) => b.netBalanceDueInclVat - a.netBalanceDueInclVat);
  }, [state.projectPartnerNames, state.partners, state.boqItems, state.materialRecipes, state.supplyDeliveries, state.equipmentRentals, supplyMetrics, rentalMetrics]);

  const filteredSubcontractors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return subcontractorAccounts;
    return subcontractorAccounts.filter((a) => a.name.toLowerCase().includes(q));
  }, [subcontractorAccounts, searchQuery]);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return supplierAccounts;
    return supplierAccounts.filter((a) => a.name.toLowerCase().includes(q));
  }, [supplierAccounts, searchQuery]);

  const activeSubcontractor =
    accountType === 'subcontractors' && selectedPartyName
      ? subcontractorAccounts.find((a) => a.name === selectedPartyName) ?? null
      : null;

  const activeSupplier =
    accountType === 'suppliers' && selectedPartyName
      ? supplierAccounts.find((a) => a.name === selectedPartyName) ?? null
      : null;

  // Overall Totals for active tab
  const subTotals = useMemo(
    () => ({
      earnedIncl: round2(subcontractorAccounts.reduce((s, a) => s + a.earnedInclVat, 0)),
      paidIncl: round2(subcontractorAccounts.reduce((s, a) => s + a.paidInclVat, 0)),
      retentionIncl: round2(subcontractorAccounts.reduce((s, a) => s + a.retentionInclVat, 0)),
      balanceIncl: round2(
        subcontractorAccounts.reduce((s, a) => s + a.netBalanceDueInclVat, 0)
      ),
    }),
    [subcontractorAccounts]
  );

  const supTotals = useMemo(
    () => ({
      billedIncl: round2(supplierAccounts.reduce((s, a) => s + a.totalInclVat, 0)),
      paidIncl: round2(supplierAccounts.reduce((s, a) => s + a.paidInclVat, 0)),
      balanceIncl: round2(supplierAccounts.reduce((s, a) => s + a.netBalanceDueInclVat, 0)),
    }),
    [supplierAccounts]
  );

  const openSubPaymentModal = (contractorName: string, suggestedBalance = 0, presetPhase = '') =>
    gate('pay_contractor', () => openSubPaymentModalNow(contractorName, suggestedBalance, presetPhase), {
      partnerName: contractorName,
    });

  const openSubPaymentModalNow = (
    contractorName: string,
    suggestedBalance = 0,
    presetPhase = ''
  ) => {
    setSubPayContractor(contractorName);
    const matchingAcc = subcontractorAccounts.find((a) => a.name === contractorName);
    const firstPendingItem = matchingAcc?.assignedItems.find((r) => r.remainingInclVat > 0.01);
    const contractorSettlement = computeContractorSettlementSummary(state, contractorName);
    const chosenPhase =
      presetPhase &&
      contractorSettlement.eligiblePhases.some((ph) => ph.phaseName === presetPhase)
        ? presetPhase
        : contractorSettlement.eligiblePhases.length === 1
        ? contractorSettlement.eligiblePhases[0].phaseName
        : '';
    setSubPayPhase(chosenPhase);
    setSubPayBoqId(firstPendingItem?.boqItemId ?? '');
    setSubPayDate(todayLocal());
    const phaseMatch = chosenPhase
      ? contractorSettlement.eligiblePhases.find((ph) => ph.phaseName === chosenPhase)
      : undefined;
    const initialSuggested =
      suggestedBalance > 0
        ? round2(suggestedBalance)
        : phaseMatch
        ? phaseMatch.remainingInclVat
        : matchingAcc && matchingAcc.netBalanceDueInclVat > 0.01
        ? matchingAcc.netBalanceDueInclVat
        : 0;
    setSubPayAmount(initialSuggested);
    setSubPayNote('');
    setSavedNotice(null);
    setEditingSubPaymentId(null);
    setFormError(null);
    setSubPayModalOpen(true);
  };

  const openEditSubPayment = (p: SubcontractorPayment) => {
    setSubPayContractor(p.subcontractorName);
    setSubPayPhase(p.phaseName ?? '');
    setSubPayBoqId(p.boqItemId ?? '');
    setSubPayDate(p.date);
    setSubPayAmount(p.amountInclVat);
    setSubPayNote(p.note);
    setSavedNotice(null);
    setEditingSubPaymentId(p.id);
    setFormError(null);
    setSubPayModalOpen(true);
  };

  const openNewClientReceipt = (presetPhase = '') => {
    const validPhase =
      presetPhase && clientSummary.eligiblePhases.some((p) => p.phaseName === presetPhase)
        ? presetPhase
        : clientSummary.eligiblePhases[0]?.phaseName ?? '';
    const phaseInfo = clientSummary.eligiblePhases.find((p) => p.phaseName === validPhase);
    setClientReceiptPhase(validPhase);
    setClientReceiptDate(todayLocal());
    setClientReceiptAmount(
      phaseInfo ? phaseInfo.remainingInclVat : clientSummary.totalRemainingInclVat
    );
    setClientReceiptNote('');
    setEditingClientReceiptId(null);
    setFormError(null);
    setSavedNotice(null);
    setClientReceiptModalOpen(true);
  };

  const openEditClientReceipt = (r: ClientReceipt) => {
    setClientReceiptPhase(r.phaseName ?? '');
    setClientReceiptDate(r.date);
    setClientReceiptAmount(r.amountInclVat);
    setClientReceiptNote(r.note);
    setEditingClientReceiptId(r.id);
    setFormError(null);
    setSavedNotice(null);
    setClientReceiptModalOpen(true);
  };

  const handleClientReceiptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const amt = round2(clientReceiptAmount);
    if (amt <= 0) return setFormError(L('أدخل مبلغ التحصيل.', 'Enter the collected amount.'));
    const dErr = dateProblem(state, clientReceiptDate, lang);
    if (dErr) return setFormError(dErr);
    if (editingClientReceiptId) {
      const orig = clientReceipts.find((r) => r.id === editingClientReceiptId);
      if (orig) {
        onUpdateClientReceipt({
          ...orig,
          date: clientReceiptDate,
          phaseName: clientReceiptPhase.trim() || undefined,
          amountInclVat: amt,
          note: clientReceiptNote.trim(),
        });
      }
      toast(L('تم حفظ تعديل التحصيل.', 'Collection updated.'));
      setEditingClientReceiptId(null);
      setClientReceiptModalOpen(false);
      return;
    }
    onAddClientReceipt({
      id: `cr-${Date.now()}`,
      date: clientReceiptDate,
      phaseName: clientReceiptPhase.trim() || undefined,
      amountInclVat: amt,
      note: clientReceiptNote.trim(),
    });
    setClientReceiptAmount(0);
    setClientReceiptNote('');
    setSavedNotice(
      L(
        `تم تسجيل تحصيل ${formatCurrency(amt, currency)}${
          clientReceiptPhase ? ` — ${clientReceiptPhase}` : ''
        }`,
        `Recorded collection of ${formatCurrency(amt, currency)}${
          clientReceiptPhase ? ` — ${clientReceiptPhase}` : ''
        }`
      )
    );
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.intent === 'pay_contractor' && initialAction.partnerName) {
      setAccountType('subcontractors');
      setSelectedPartyName(initialAction.partnerName);
      const matching = subcontractorAccounts.find(
        (a) => a.name === initialAction.partnerName
      );
      if (matching && matching.netBalanceDueInclVat > 0) {
        openSubPaymentModal(matching.name, matching.netBalanceDueInclVat);
      }
    }
    onConsumeAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction?.nonce]);

  const handleSubPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!subPayContractor.trim()) return setFormError(L('اختر المقاول.', 'Choose the subcontractor.'));
    if (subPayAmount <= 0) return setFormError(L('أدخل مبلغ الدفعة.', 'Enter the amount.'));
    const subDateErr = dateProblem(state, subPayDate, lang);
    if (subDateErr) return setFormError(subDateErr);
    const paidVal = round2(subPayAmount);
    // Paying more than the contractor has earned must be a conscious decision (an advance)
    {
      const acc = subcontractorAccounts.find((a) => a.name === subPayContractor.trim());
      const editedOld = editingSubPaymentId
        ? subcontractorPayments.find((p) => p.id === editingSubPaymentId)?.amountInclVat ?? 0
        : 0;
      const due = round2(Math.max(0, (acc?.netBalanceDueInclVat ?? 0) + editedOld));
      if (paidVal > due + 0.01) {
        const ok = await confirm({
          title: L('المبلغ أكبر من المستحق للمقاول', 'Amount exceeds what the contractor has earned'),
          message: L(
            `المستحق لـ«${subPayContractor.trim()}» حالياً ${formatCurrency(due, currency)}، والمبلغ المدخل ${formatCurrency(paidVal, currency)}. الفرق ${formatCurrency(round2(paidVal - due), currency)} سيُسجل كدفعة مقدمة على حسابه. هل تريد المتابعة؟`,
            `${subPayContractor.trim()} has ${formatCurrency(due, currency)} due; you entered ${formatCurrency(paidVal, currency)}. The difference of ${formatCurrency(round2(paidVal - due), currency)} will be recorded as an advance. Continue?`
          ),
          confirmLabel: L('نعم، دفعة مقدمة', 'Yes, as an advance'),
          cancelLabel: L('رجوع للتعديل', 'Go back'),
        });
        if (!ok) return;
      }
    }
    if (editingSubPaymentId) {
      const orig = subcontractorPayments.find((p) => p.id === editingSubPaymentId);
      if (orig) {
        onUpdateSubcontractorPayment({
          ...orig,
          date: subPayDate,
          subcontractorName: subPayContractor.trim(),
          boqItemId: subPayBoqId || undefined,
          phaseName: subPayPhase.trim() || undefined,
          amountInclVat: paidVal,
          note: subPayNote.trim(),
        });
      }
      toast(L('تم حفظ تعديل الدفعة.', 'Payment updated.'));
      setEditingSubPaymentId(null);
      setSubPayModalOpen(false);
      return;
    }
    onAddSubcontractorPayment({
      id: `subpay-${Date.now()}`,
      date: subPayDate,
      subcontractorName: subPayContractor.trim(),
      boqItemId: subPayBoqId || undefined,
      phaseName: subPayPhase.trim() || undefined,
      amountInclVat: paidVal,
      note: subPayNote.trim(),
    });
    setSubPayAmount(0);
    setSubPayNote('');
    setSavedNotice(
      lang === 'ar'
        ? `تم تسجيل دفعة بمبلغ ${formatCurrency(paidVal, currency)} للمقاول ${subPayContractor.trim()}`
        : `Recorded payment of ${formatCurrency(paidVal, currency)} for ${subPayContractor.trim()}`
    );
  };

  const openSupplierInvoicePay = (deliveryId: string, remaining: number) => {
    setEditingSupPaymentId(null);
    setFormError(null);
    setSupPayDeliveryId(deliveryId);
    setSupPayDate(todayLocal());
    setSupPayAmount(round2(remaining));
    setSupPayNote('');
    setSavedNotice(null);
  };

  const openEditSupplierPayment = (deliveryId: string, p: PaymentInstallment) => {
    setSupPayDeliveryId(deliveryId);
    setEditingSupPaymentId(p.id);
    setSupPayDate(p.date);
    setSupPayAmount(p.amountInclVat);
    setSupPayNote(p.note);
    setSavedNotice(null);
    setFormError(null);
  };

  const handleSupplierPaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!supPayDeliveryId) return;
    if (supPayAmount <= 0) return setFormError(L('أدخل مبلغ الدفعة.', 'Enter the amount.'));
    const supDateErr = dateProblem(state, supPayDate, lang);
    if (supDateErr) return setFormError(supDateErr);
    const paidVal = round2(supPayAmount);
    const target = supplyMetrics.find((sm) => sm.delivery.id === supPayDeliveryId);
    const editingPay = editingSupPaymentId ? target?.delivery.payments.find((p) => p.id === editingSupPaymentId) : undefined;
    const maxAllowed = round2((target?.remainingBalanceInclVat ?? 0) + (editingPay?.amountInclVat ?? 0));
    if (paidVal > maxAllowed + 0.005) {
      return setFormError(
        L(`المبلغ أكبر من المتبقي على الفاتورة (${formatCurrency(maxAllowed, currency)}).`, `Exceeds the invoice balance (${formatCurrency(maxAllowed, currency)}).`)
      );
    }
    if (editingPay) {
      onUpdateSupplyPayment(supPayDeliveryId, { ...editingPay, date: supPayDate, amountInclVat: paidVal, note: supPayNote.trim() });
      toast(L('تم حفظ تعديل الدفعة.', 'Payment updated.'));
      setEditingSupPaymentId(null);
      setSupPayDeliveryId(null);
      return;
    }
    onAddSupplyPayment(supPayDeliveryId, {
      id: `pay-${Date.now()}`,
      date: supPayDate,
      amountInclVat: paidVal,
      note: supPayNote.trim(),
    });
    setSupPayAmount(0);
    setSupPayNote('');
    setSavedNotice(
      lang === 'ar'
        ? `تم تسجيل سداد فاتورة مورد بمبلغ ${formatCurrency(paidVal, currency)}`
        : `Recorded supplier invoice payment of ${formatCurrency(paidVal, currency)}`
    );
  };

  const openEditPartnerModal = (role: PartnerRole, name: string) => {
    const existing = findPartnerProfile(state, role, name);
    setEditPartnerModal({
      role,
      name,
      id: existing?.id ?? `partner-${role === 'subcontractor' ? 'sub' : 'sup'}-${Date.now()}`,
      entityType: existing?.entityType ?? 'company',
      nationalId: existing?.nationalId ?? '',
      mobile: existing?.mobile ?? '',
      crNumber: existing?.crNumber ?? '',
      contactPersonName: existing?.contactPersonName ?? '',
      contactPersonPhone: existing?.contactPersonPhone ?? '',
      vatRegistered: existing?.vatRegistered ?? (existing?.entityType ?? 'company') !== 'individual',
    });
  };

  const handleSavePartnerModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPartnerModal) return;
    onSavePartner({
      id: editPartnerModal.id,
      role: editPartnerModal.role,
      entityType: editPartnerModal.entityType,
      name: editPartnerModal.name,
      vatRegistered: editPartnerModal.vatRegistered,
      ...(editPartnerModal.entityType === 'individual'
        ? {
            nationalId: editPartnerModal.nationalId.trim() || undefined,
            mobile: editPartnerModal.mobile.trim() || undefined,
          }
        : {
            crNumber: editPartnerModal.crNumber.trim() || undefined,
            contactPersonName: editPartnerModal.contactPersonName.trim() || undefined,
            contactPersonPhone: editPartnerModal.contactPersonPhone.trim() || undefined,
          }),
    });
    setEditPartnerModal(null);
  };

  const handleExportSubcontractorStatement = async (acc: SubcontractorAccountSummary) => {
    const { exportAccountStatementExcel } = await loadExcel();
    const measurements = state.progressMeasurements.filter(
      (pm) => pm.subcontractorName === acc.name
    );
    const payments = subcontractorPayments.filter((p) => p.subcontractorName === acc.name);

    const ledgerRows = [
      ...measurements.map((pm) => {
        const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
        const boqLabel = boq
          ? `${lang === 'ar' ? boq.descriptionAr : boq.descriptionEn} (${boq.itemCode})`
          : '';
        const incl = getMeasurementPayable(state, pm).incl;
        return {
          [lang === 'ar' ? 'التاريخ' : 'Date']: pm.date,
          [lang === 'ar' ? 'النوع' : 'Type']:
            lang === 'ar' ? 'مستخلص إنجاز' : 'Progress Certificate',
          [lang === 'ar' ? 'البند' : 'BOQ Item']: boqLabel,
          [lang === 'ar' ? 'البيان' : 'Description']: `${pm.phaseName} (${formatNumber(
            pm.newlyExecutedQty
          )} ${boq?.unit ?? ''})`,
          [lang === 'ar' ? 'له / مستحق (شامل 15%)' : 'Earned Incl. VAT']: incl,
          [lang === 'ar' ? 'مدفوع (شامل 15%)' : 'Paid Incl. VAT']: 0,
        };
      }),
      ...payments.map((p) => {
        const boq = p.boqItemId ? state.boqItems.find((b) => b.id === p.boqItemId) : undefined;
        const boqLabel = boq
          ? `${lang === 'ar' ? boq.descriptionAr : boq.descriptionEn} (${boq.itemCode})`
          : lang === 'ar'
          ? 'دفعة عامة (على الحساب)'
          : 'General (On Account)';
        return {
          [lang === 'ar' ? 'التاريخ' : 'Date']: p.date,
          [lang === 'ar' ? 'النوع' : 'Type']: lang === 'ar' ? 'دفعة سداد' : 'Payment',
          [lang === 'ar' ? 'البند' : 'BOQ Item']: boqLabel,
          [lang === 'ar' ? 'البيان' : 'Description']: p.note || '—',
          [lang === 'ar' ? 'له / مستحق (شامل 15%)' : 'Earned Incl. VAT']: 0,
          [lang === 'ar' ? 'مدفوع (شامل 15%)' : 'Paid Incl. VAT']: p.amountInclVat,
        };
      }),
    ].sort((a, b) => String(Object.values(a)[0]).localeCompare(String(Object.values(b)[0])));

    exportAccountStatementExcel({
      type: 'subcontractor',
      partyName: acc.name,
      quotationRef: state.projectInfo.quotationRef,
      lang,
      summaryRows: [
        { label: t(lang, 'subcontractor'), value: acc.name },
        { label: t(lang, 'totalAssignedValueIncl'), value: acc.assignedInclVat },
        { label: t(lang, 'earnedValueIncl'), value: acc.earnedInclVat },
        { label: t(lang, 'paidToContractor'), value: acc.paidInclVat },
        { label: t(lang, 'netBalanceDue'), value: acc.netBalanceDueInclVat },
      ],
      detailRows: acc.assignedItems.map((r) => ({
        [t(lang, 'description')]: r.description,
        [t(lang, 'itemCode')]: r.itemCode,
        [t(lang, 'allocatedQtyLabel')]: r.allocatedQty,
        [t(lang, 'laborUnitRate')]: r.unitRateExclVat,
        [t(lang, 'cumulativeExecuted')]: r.executedQty,
        [t(lang, 'earnedValueIncl')]: r.earnedInclVat,
        [t(lang, 'paidAmount')]: r.paidInclVat,
        [t(lang, 'remainingBalance')]: r.remainingInclVat,
      })),
      detailSheetName: 'BOQ_Breakdown',
      transactionRows: ledgerRows,
      transactionSheetName: 'Statement_Ledger',
    });
  };

  const handleExportSupplierStatement = async (acc: SupplierAccountSummary) => {
    const { exportAccountStatementExcel } = await loadExcel();
    const deliveries = supplyMetrics.filter((sm) => sm.delivery.supplierName === acc.name);
    const rentals = rentalMetrics.filter((rm) => rm.rental.lessorName === acc.name);
    const txRows: Record<string, unknown>[] = [];
    for (const sm of deliveries) {
      for (const p of sm.delivery.payments) {
        txRows.push({
          [t(lang, 'paymentDate')]: p.date,
          [t(lang, 'itemCode')]: sm.boqItem?.itemCode ?? '',
          [t(lang, 'material')]: sm.material?.materialName ?? '',
          [t(lang, 'paidAmount')]: p.amountInclVat,
          [t(lang, 'paymentNote')]: p.note,
        });
      }
    }
    for (const rm of rentals) {
      for (const p of rm.rental.payments) {
        txRows.push({
          [t(lang, 'paymentDate')]: p.date,
          [t(lang, 'itemCode')]: rm.boqItem?.itemCode ?? L('معدة', 'Equipment'),
          [t(lang, 'material')]: `${L('إيجار', 'Rental')}: ${rm.rental.equipmentName}`,
          [t(lang, 'paidAmount')]: p.amountInclVat,
          [t(lang, 'paymentNote')]: p.note,
        });
      }
    }

    exportAccountStatementExcel({
      type: 'supplier',
      partyName: acc.name,
      quotationRef: state.projectInfo.quotationRef,
      lang,
      summaryRows: [
        { label: t(lang, 'supplier'), value: acc.name },
        { label: t(lang, 'totalBilledInclVat'), value: acc.totalInclVat },
        { label: t(lang, 'totalPaidToSuppliers'), value: acc.paidInclVat },
        { label: t(lang, 'netBalanceDue'), value: acc.netBalanceDueInclVat },
      ],
      detailRows: [
        ...deliveries.map((sm) => ({
          [t(lang, 'deliveryDate')]: sm.delivery.date,
          [t(lang, 'itemCode')]: sm.boqItem?.itemCode ?? '',
          [t(lang, 'material')]: sm.material?.materialName ?? '',
          [t(lang, 'deliveredQty')]: sm.delivery.deliveredQty,
          [t(lang, 'exclVat')]: sm.totalExclVat,
          [t(lang, 'inclVat')]: sm.totalInclVat,
          [t(lang, 'paidAmount')]: sm.paidAmountInclVat,
          [t(lang, 'remainingBalance')]: sm.remainingBalanceInclVat,
          [t(lang, 'paymentStatus')]: sm.paymentStatus,
        })),
        ...rentals.map((rm) => ({
          [t(lang, 'deliveryDate')]: rm.rental.startDate,
          [t(lang, 'itemCode')]: rm.boqItem?.itemCode ?? L('إيجار معدة', 'Equipment'),
          [t(lang, 'material')]: `${rm.rental.equipmentName} (${rm.activeDays} ${L('يوم', 'd')})`,
          [t(lang, 'deliveredQty')]: rm.activeDays,
          [t(lang, 'exclVat')]: rm.totalExclVat,
          [t(lang, 'inclVat')]: rm.totalInclVat,
          [t(lang, 'paidAmount')]: rm.paidAmountInclVat,
          [t(lang, 'remainingBalance')]: rm.remainingBalanceInclVat,
          [t(lang, 'paymentStatus')]: rm.paymentStatus,
        })),
      ],
      detailSheetName: 'Supplier_Invoices',
      transactionRows: txRows,
      transactionSheetName: 'Payment_Installments',
    });
  };

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  // Focused, distraction-free Client Collection Entry View
  if (clientReceiptModalOpen) {
    const isEdit = !!editingClientReceiptId;
    const selectableClientPhases = isEdit
      ? clientSummary.phases
      : clientSummary.eligiblePhases;
    const chosenPhaseInfo = clientSummary.phases.find(
      (p) => p.phaseName === clientReceiptPhase
    );

    return (
      <FocusedEntryView
        lang={lang}
        title={
          isEdit
            ? L('تعديل دفعة محصّلة من المالك', 'Edit Client Collection')
            : L('تسجيل دفعة محصّلة من المالك', 'Record Client Collection')
        }
        subtitle={state.projectInfo.clientName || undefined}
        isEdit={isEdit}
        onBack={() => {
          setClientReceiptModalOpen(false);
          setSavedNotice(null);
        }}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
            <div className="font-bold text-slate-900">
              {L('ملخص التحصيل', 'Collection Summary')}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{L('قيمة الأعمال المنجزة (شامل الضريبة)', 'Value of Work Executed (Incl. VAT)')}</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {formatCurrency(
                  chosenPhaseInfo ? chosenPhaseInfo.grossInclVat : clientSummary.totalGrossInclVat,
                  currency
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{L('المتحصلات السابقة', 'Previous Collections')}</span>
              <span className="font-mono-num font-semibold text-emerald-700">
                {formatCurrency(
                  chosenPhaseInfo ? chosenPhaseInfo.collectedInclVat : clientSummary.totalCollectedInclVat,
                  currency
                )}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <span className="font-semibold text-slate-900">{L('الرصيد المستحق على المالك', 'Receivable Balance')}</span>
              <span className="font-mono-num font-bold text-teal-800">
                {formatCurrency(
                  chosenPhaseInfo ? chosenPhaseInfo.remainingInclVat : clientSummary.totalRemainingInclVat,
                  currency
                )}
              </span>
            </div>
            {!isEdit && clientReceiptAmount > 0 && (() => {
              // Allocation of this payment: output VAT, self-financing recovery, costs and obligations, profit
              const sp = splitOwnerReceipt(state, clientReceiptAmount);
              const rows: Array<{ label: string; value: number; cls: string; note?: string }> = [
                { label: L('ضريبة القيمة المضافة (ضريبة مخرجات)', 'VAT (output tax)'), value: sp.vat, cls: 'text-slate-600' },
                ...(sp.repaysPocket > 0.005
                  ? [{ label: L('استرداد التمويل الذاتي', 'Self-financing recovered'), value: sp.repaysPocket, cls: 'text-slate-900' }]
                  : []),
                {
                  label: L('تغطية التكاليف والالتزامات', 'Costs and obligations'),
                  value: sp.costs,
                  cls: 'text-slate-900',
                },
                { label: L('ربح محقق قابل للتوزيع', 'Realized distributable profit'), value: sp.profit, cls: 'text-emerald-700' },
              ];
              return (
                <div className="pt-3 mt-1 border-t-2 border-slate-200 space-y-2">
                  <div className="font-bold text-slate-900">{L('توزيع الدفعة', 'Payment allocation')}</div>
                  {rows.map((r) => (
                    <div key={r.label} className="flex items-center justify-between">
                      <span className={r.cls === 'text-slate-600' ? 'text-slate-600' : `font-semibold ${r.cls}`}>{r.label}</span>
                      <span className={`font-mono-num font-semibold ${r.cls}`}>{formatCurrency(r.value, currency)}</span>
                    </div>
                  ))}
                  <div className="text-[11px] text-slate-500 leading-relaxed">
                    {sp.after.selfFundedExclVat > 0.005
                      ? L(
                          `تمويل ذاتي غير مسترد بعد هذه الدفعة: ${formatCurrency(sp.after.selfFundedExclVat, currency)}.`,
                          `Self-financing not yet recovered after this payment: ${formatCurrency(sp.after.selfFundedExclVat, currency)}.`
                        )
                      : L(
                          `الرصيد بعد الدفعة: ربح قابل للتوزيع ${formatCurrency(sp.after.profitAvailableExclVat, currency)}، ورصيد محجوز للالتزامات والتكاليف ${formatCurrency(sp.after.keepForCostsExclVat, currency)}. المبالغ قبل الضريبة.`,
                          `Balance after this payment: distributable profit ${formatCurrency(sp.after.profitAvailableExclVat, currency)}, reserved for obligations and costs ${formatCurrency(sp.after.keepForCostsExclVat, currency)}. Amounts before VAT.`
                        )}
                  </div>
                </div>
              );
            })()}
          </div>
        }
      >
        <form onSubmit={handleClientReceiptSubmit} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('المرحلة المستحقة للتحصيل', 'Pending Phase')}</label>
              <select
                value={clientReceiptPhase}
                onChange={(e) => {
                  const next = e.target.value;
                  setClientReceiptPhase(next);
                  const found = clientSummary.eligiblePhases.find((p) => p.phaseName === next);
                  if (found) setClientReceiptAmount(found.remainingInclVat);
                  else if (!next) setClientReceiptAmount(clientSummary.totalRemainingInclVat);
                }}
                className={INPUT_CLS}
              >
                <option value="">
                  {L('تحصيل عام (تراكمي على المشروع)', 'General Collection (Cumulative)')}
                </option>
                {selectableClientPhases.map((p) => (
                  <option key={p.phaseName} value={p.phaseName}>
                    {p.phaseName}
                    {p.isPartialFollowUp ? ` · ${formatInstallmentLabel(p.nextInstallmentNumber, lang)}` : ''} —{' '}
                    {formatCurrency(p.remainingInclVat, currency)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLS}>{L('تاريخ التحصيل', 'Collection Date')}</label>
              <input
                type="date"
                required
                value={clientReceiptDate}
                onChange={(e) => setClientReceiptDate(e.target.value)}
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className={LABEL_CLS}>{L('المبلغ المحصّل (شامل الضريبة)', 'Collected Amount (Incl. VAT)')}</label>
              {(chosenPhaseInfo ? chosenPhaseInfo.remainingInclVat : clientSummary.totalRemainingInclVat) > 0.01 && (
                <button
                  type="button"
                  onClick={() =>
                    setClientReceiptAmount(
                      round2(
                        chosenPhaseInfo
                          ? chosenPhaseInfo.remainingInclVat
                          : clientSummary.totalRemainingInclVat
                      )
                    )
                  }
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  {L('تعبئة المتبقي بالكامل', 'Fill full remaining')}
                </button>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={clientReceiptAmount || ''}
              onChange={(e) => setClientReceiptAmount(Number(e.target.value) || 0)}
              onWheel={(e) => (e.target as HTMLInputElement).blur()}
              className={`${INPUT_CLS} font-mono-num`}
            />
          </div>

          <div>
            <label className={LABEL_CLS}>{L('مرجع الحوالة / ملاحظة', 'Transfer Ref / Note')}</label>
            <input
              type="text"
              value={clientReceiptNote}
              onChange={(e) => setClientReceiptNote(e.target.value)}
              placeholder={L('رقم الحوالة البنكية أو الشيك...', 'Bank transfer or cheque reference...')}
              className={INPUT_CLS}
            />
          </div>

          <FieldError message={formError} />
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setClientReceiptModalOpen(false);
                setSavedNotice(null);
              }}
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

  // Focused, distraction-free Contractor Payment View
  if (subPayModalOpen) {
    const isEdit = !!editingSubPaymentId;
    // Everyone can be paid (advances included); those with a balance due are listed first
    const selectableContractors = isEdit
      ? subcontractorAccounts
      : [...subcontractorAccounts].sort(
          (a, b) => Number(b.netBalanceDueInclVat > 0.01) - Number(a.netBalanceDueInclVat > 0.01)
        );
    const selectedContractorAccount = subcontractorAccounts.find(
      (a) => a.name === subPayContractor
    );
    const selectedContractorSettlement = subPayContractor
      ? computeContractorSettlementSummary(state, subPayContractor)
      : null;
    const selectableContractorPhases = isEdit
      ? selectedContractorSettlement?.phases ?? []
      : selectedContractorSettlement?.eligiblePhases ?? [];

    // Hide already-settled items from new-payment selectors (keep open/pending items)
    const selectableAssignedItems = (selectedContractorAccount?.assignedItems ?? []).filter(
      (row) => isEdit || row.remainingInclVat > 0.01 || row.boqItemId === subPayBoqId
    );
    const contractorAssignedIds = new Set(
      (selectedContractorAccount?.assignedItems ?? []).map((r) => r.boqItemId)
    );
    const otherProjectBoqItems = state.boqItems.filter((b) => !contractorAssignedIds.has(b.id));

    const preview = computeContractorPaymentImpactPreview(state, lang, {
      subcontractorName: subPayContractor,
      amountInclVat: Number(subPayAmount) || 0,
      boqItemId: subPayBoqId || undefined,
      editingPaymentId: editingSubPaymentId,
    });

    return (
      <FocusedEntryView
        lang={lang}
        title={editingSubPaymentId ? L('تعديل دفعة مقاول', 'Edit contractor payment') : t(lang, 'recordContractorPayment')}
        subtitle={subPayContractor || undefined}
        isEdit={!!editingSubPaymentId}
        onBack={() => {
          setSubPayModalOpen(false);
          setSavedNotice(null);
        }}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={<ImpactPreviewCard preview={preview} lang={lang} />}
      >
        <form onSubmit={handleSubPaymentSubmit} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'subcontractor')}
              </label>
              <select
                value={subPayContractor}
                onChange={(e) => {
                  const next = e.target.value;
                  setSubPayContractor(next);
                  setSubPayPhase('');
                  setSubPayBoqId('');
                  // The amount must follow the chosen contractor, never keep the previous one's balance
                  if (!isEdit) {
                    const acc = subcontractorAccounts.find((a) => a.name === next);
                    setSubPayAmount(acc && acc.netBalanceDueInclVat > 0.01 ? round2(acc.netBalanceDueInclVat) : 0);
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {selectableContractors.map((acc) => (
                  <option key={acc.name} value={acc.name}>
                    {acc.name} ({L('متبقي', 'Due')}: {formatCurrency(acc.netBalanceDueInclVat, currency)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {L('المرحلة المستحقة', 'Pending Phase')}
              </label>
              <select
                value={subPayPhase}
                onChange={(e) => {
                  const nextPhase = e.target.value;
                  setSubPayPhase(nextPhase);
                  const found = selectableContractorPhases.find((p) => p.phaseName === nextPhase);
                  if (found && !isEdit) {
                    setSubPayAmount(found.remainingInclVat);
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">
                  {L('كل المراحل المستحقة (دفعة عامة)', 'All Pending Phases (General)')}
                </option>
                {selectableContractorPhases.map((ph) => (
                  <option key={ph.phaseName} value={ph.phaseName}>
                    {ph.phaseName}
                    {ph.isPartialFollowUp
                      ? ` · ${formatInstallmentLabel(ph.nextInstallmentNumber, lang)}`
                      : ''}{' '}
                    — {formatCurrency(ph.remainingInclVat, currency)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interactive BOQ Reconciliation Table (Pending Items Only for New Payments) */}
          {selectableAssignedItems.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/40">
              <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  {L('مطابقة بنود المقاول المستحقة', 'Contractor Pending BOQ Items')}
                </div>
                {subPayBoqId && (
                  <button
                    type="button"
                    onClick={() => setSubPayBoqId('')}
                    className="text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap"
                  >
                    {L('دفعة عامة (كل البنود)', 'General (All Items)')}
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start border-collapse">
                  <thead>
                    <tr className="bg-white border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 px-3 text-start">{L('البند', 'BOQ Item')}</th>
                      <th className="py-2 px-3 text-end whitespace-nowrap">{L('المنجز', 'Executed')}</th>
                      <th className="py-2 px-3 text-end whitespace-nowrap">{L('المستحق', 'Earned')}</th>
                      <th className="py-2 px-3 text-end whitespace-nowrap">{L('المدفوع', 'Paid')}</th>
                      <th className="py-2 px-3 text-end whitespace-nowrap">{L('المتبقي', 'Remaining')}</th>
                      <th className="py-2 px-3 text-end" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {selectableAssignedItems.map((row) => {
                      const isSelected = subPayBoqId === row.boqItemId;
                      return (
                        <tr
                          key={row.boqItemId}
                          onClick={() => setSubPayBoqId(row.boqItemId)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 min-w-[170px]">
                            <div className="font-semibold text-slate-900 leading-snug">
                              {row.description || row.itemCode}
                            </div>
                            <div className="text-[10px] font-mono-num text-slate-400">
                              {row.itemCode}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-num text-slate-700 whitespace-nowrap">
                            {formatNumber(row.executedQty)} {row.unit}
                            <div className="text-[10px] text-slate-400">
                              / {formatNumber(row.allocatedQty)} {row.unit}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrency(row.earnedInclVat, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-num text-emerald-700 font-medium whitespace-nowrap">
                            {formatCurrency(row.paidInclVat, currency)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-end font-mono-num font-bold whitespace-nowrap ${
                              row.remainingInclVat > 0.01
                                ? 'text-violet-700'
                                : row.remainingInclVat < -0.01
                                ? 'text-red-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {formatCurrency(row.remainingInclVat, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-end whitespace-nowrap">
                            {row.remainingInclVat > 0.01 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSubPayBoqId(row.boqItemId);
                                  setSubPayAmount(round2(row.remainingInclVat));
                                }}
                                className="px-2 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md"
                              >
                                {L('تعبئة المتبقي', 'Fill due')}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {selectedContractorAccount && Math.abs(selectedContractorAccount.unallocatedPaidInclVat) > 0.01 && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {L(
                      'دفعات عامة سابقة على الحساب:',
                      'Previous general payments on account:'
                    )}
                  </span>
                  <span className="font-mono-num font-bold">
                    {formatCurrency(selectedContractorAccount.unallocatedPaidInclVat, currency)}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'paymentDate')}
              </label>
              <input
                type="date"
                required
                value={subPayDate}
                onChange={(e) => setSubPayDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'boqItem')}
              </label>
              <select
                value={subPayBoqId}
                onChange={(e) => setSubPayBoqId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">
                  {L('كل البنود (دفعة عامة على الحساب)', 'All items (General payment on account)')}
                </option>
                {selectableAssignedItems.length > 0 && (
                  <optgroup label={L('بنود مستحقة لهذا المقاول', 'Pending contractor items')}>
                    {selectableAssignedItems.map((row) => (
                      <option key={row.boqItemId} value={row.boqItemId}>
                        {row.description || row.itemCode} — {L('منجز', 'Earned')}:{' '}
                        {formatCurrency(row.earnedInclVat, currency)} | {L('مدفوع', 'Paid')}:{' '}
                        {formatCurrency(row.paidInclVat, currency)} | {L('متبقي', 'Due')}:{' '}
                        {formatCurrency(row.remainingInclVat, currency)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {isEdit && otherProjectBoqItems.length > 0 && (
                  <optgroup label={L('بنود أخرى في المشروع', 'Other project BOQ items')}>
                    {otherProjectBoqItems.map((b) => (
                      <option key={b.id} value={b.id}>
                        {(lang === 'ar' ? b.descriptionAr : b.descriptionEn) || b.itemCode} ({b.itemCode})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium text-slate-600">
                {t(lang, 'paidAmount')}
              </label>
              {selectedContractorAccount && selectedContractorAccount.netBalanceDueInclVat > 0.01 && (
                <button
                  type="button"
                  onClick={() => {
                    const matchedPhase = subPayPhase
                      ? selectableContractorPhases.find((p) => p.phaseName === subPayPhase)
                      : undefined;
                    const matchedItem = subPayBoqId
                      ? selectedContractorAccount.assignedItems.find(
                          (r) => r.boqItemId === subPayBoqId
                        )
                      : undefined;
                    const suggested =
                      matchedPhase && matchedPhase.remainingInclVat > 0.01
                        ? matchedPhase.remainingInclVat
                        : matchedItem && matchedItem.remainingInclVat > 0.01
                        ? matchedItem.remainingInclVat
                        : selectedContractorAccount.netBalanceDueInclVat;
                    setSubPayAmount(round2(suggested));
                  }}
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  {L('تعبئة صافي المتبقي', 'Fill net remaining')}
                </button>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={subPayAmount || ''}
              onChange={(e) => setSubPayAmount(Number(e.target.value) || 0)}
              onWheel={(e) => (e.target as HTMLInputElement).blur()}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'paymentNote')}
            </label>
            <input
              type="text"
              value={subPayNote}
              onChange={(e) => setSubPayNote(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <FieldError message={formError} />
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setSubPayModalOpen(false);
                setSavedNotice(null);
              }}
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

  // Focused, distraction-free Supplier Invoice Payment View
  if (supPayDeliveryId) {
    const targetMetric = supplyMetrics.find((sm) => sm.delivery.id === supPayDeliveryId);
    const preview = computeSupplierPaymentImpactPreview(state, lang, {
      deliveryId: supPayDeliveryId,
      amountInclVat: Number(supPayAmount) || 0,
    });

    return (
      <FocusedEntryView
        lang={lang}
        title={editingSupPaymentId ? L('تعديل دفعة مورد', 'Edit supplier payment') : t(lang, 'addPaymentEntry')}
        isEdit={!!editingSupPaymentId}
        subtitle={
          targetMetric
            ? `${targetMetric.delivery.supplierName} · ${targetMetric.material?.materialName ?? ''} (${targetMetric.delivery.date})`
            : activeSupplier?.name
        }
        onBack={() => {
          setSupPayDeliveryId(null);
          setSavedNotice(null);
        }}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={<ImpactPreviewCard preview={preview} lang={lang} />}
      >
        <form onSubmit={handleSupplierPaySubmit} className="p-6 space-y-5" noValidate>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'paymentDate')}
            </label>
            <input
              type="date"
              required
              value={supPayDate}
              onChange={(e) => setSupPayDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'paidAmount')}
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={supPayAmount || ''}
              onChange={(e) => setSupPayAmount(Number(e.target.value) || 0)}
              onWheel={(e) => (e.target as HTMLInputElement).blur()}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'paymentNote')}
            </label>
            <input
              type="text"
              value={supPayNote}
              onChange={(e) => setSupPayNote(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <FieldError message={formError} />
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setSupPayDeliveryId(null);
                setSavedNotice(null);
              }}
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

  // Lump-sum supplier payment spread over open invoices (oldest first)
  if (lumpSupplier) {
    const open = supplyMetrics
      .filter((sm) => sm.delivery.supplierName === lumpSupplier && sm.remainingBalanceInclVat > 0.005)
      .sort((a, b) => a.delivery.date.localeCompare(b.delivery.date));
    const totalOpen = round2(open.reduce((s, sm) => s + sm.remainingBalanceInclVat, 0));
    const amt = Number(lumpAmount) || 0;
    let left = amt;
    const plan = open.map((sm) => {
      const part = round2(Math.max(0, Math.min(left, sm.remainingBalanceInclVat)));
      left = round2(left - part);
      return { sm, part };
    });
    const submitLump = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      if (amt <= 0) return setFormError(L('أدخل المبلغ.', 'Enter the amount.'));
      if (amt > totalOpen + 0.005)
        return setFormError(L(`المبلغ أكبر من إجمالي المتبقي (${formatCurrency(totalOpen, currency)}).`, `Exceeds the total balance (${formatCurrency(totalOpen, currency)}).`));
      const ok = onAddSupplierLumpPayment(lumpSupplier, amt, lumpDate, lumpNote.trim());
      if (!ok) return setFormError(L('تعذر توزيع الدفعة.', 'Could not allocate the payment.'));
      toast(L(`تم تسجيل ${formatCurrency(amt, currency)} وتوزيعها على الفواتير.`, `Recorded ${formatCurrency(amt, currency)} across invoices.`));
      setLumpSupplier(null);
    };
    return (
      <FocusedEntryView
        lang={lang}
        title={L('دفعة على الحساب', 'Payment on account')}
        subtitle={lumpSupplier}
        onBack={() => setLumpSupplier(null)}
        preview={
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-100/60 border-b border-slate-200 text-xs font-bold text-slate-700">
              {L('توزيع الدفعة على الفواتير المفتوحة (الأقدم أولاً)', 'Allocation over open invoices (oldest first)')}
            </div>
            <ul className="divide-y divide-slate-100 text-xs">
              {plan.map(({ sm, part }) => (
                <li key={sm.delivery.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="font-mono-num text-slate-500">{sm.delivery.date}</span> · {sm.material?.materialName ?? ''}
                    <span className="block text-slate-500 font-mono-num">
                      {L('متبقي', 'Due')} {formatCurrency(sm.remainingBalanceInclVat, currency)}
                    </span>
                  </span>
                  <span className={`font-mono-num font-bold ${part > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {part > 0 ? formatCurrency(part, currency) : '—'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        }
      >
        <form onSubmit={submitLump} className="p-6 space-y-5" noValidate>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
            {L('إجمالي المتبقي للمورد', 'Total owed')}: <strong className="font-mono-num">{formatCurrency(totalOpen, currency)}</strong> ·{' '}
            {open.length} {L('فاتورة مفتوحة', 'open invoices')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('المبلغ (شامل الضريبة)', 'Amount (incl. VAT)')}</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  autoFocus
                  value={lumpAmount}
                  onChange={(e) => setLumpAmount(e.target.value)}
                  onWheel={(e) => (e.target as HTMLInputElement).blur()}
                  className={`${INPUT_CLS} font-mono-num`}
                />
                <button
                  type="button"
                  onClick={() => setLumpAmount(String(totalOpen))}
                  className="px-2.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg whitespace-nowrap"
                >
                  {L('الكل', 'All')}
                </button>
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'paymentDate')}</label>
              <input type="date" value={lumpDate} onChange={(e) => setLumpDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
          </div>
          <div>
            <label className={LABEL_CLS}>{t(lang, 'paymentNote')}</label>
            <input
              type="text"
              value={lumpNote}
              onChange={(e) => setLumpNote(e.target.value)}
              placeholder={L('رقم التحويل أو الشيك…', 'Transfer / cheque no.…')}
              className={INPUT_CLS}
            />
          </div>
          <FieldError message={formError} />
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button type="button" onClick={() => setLumpSupplier(null)} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {t(lang, 'cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  // Focused, distraction-free Partner Registration & Contact Edit View
  if (editPartnerModal) {
    return (
      <FocusedEntryView
        lang={lang}
        title={t(lang, 'editPartnerDetails')}
        subtitle={editPartnerModal.name}
        onBack={() => setEditPartnerModal(null)}
      >
        <form onSubmit={handleSavePartnerModal} className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">
              {t(lang, 'entityTypeLabel')}
            </span>
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() =>
                  setEditPartnerModal({ ...editPartnerModal, entityType: 'individual', vatRegistered: false })
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                  editPartnerModal.entityType === 'individual'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span>{t(lang, 'entityIndividual')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditPartnerModal({ ...editPartnerModal, entityType: 'company', vatRegistered: true })
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                  editPartnerModal.entityType === 'company'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{t(lang, 'entityCompany')}</span>
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={editPartnerModal.vatRegistered}
              onChange={(e) => setEditPartnerModal({ ...editPartnerModal, vatRegistered: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              <span className="font-semibold">{L('مسجّل في ضريبة القيمة المضافة', 'VAT registered')}</span>
              <span className="block text-slate-500 mt-0.5">
                {L(
                  'إذا لم يكن مسجلاً (مثل أغلب الأفراد) تُحسب مستحقاته بدون إضافة 15%.',
                  'If not registered (most individuals), dues are calculated without the 15%.'
                )}
              </span>
            </span>
          </label>

          {editPartnerModal.entityType === 'individual' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'nationalIdOptional')}
                </label>
                <input
                  type="text"
                  value={editPartnerModal.nationalId}
                  onChange={(e) =>
                    setEditPartnerModal({ ...editPartnerModal, nationalId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'mobileOptional')}
                </label>
                <input
                  type="text"
                  value={editPartnerModal.mobile}
                  onChange={(e) =>
                    setEditPartnerModal({ ...editPartnerModal, mobile: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'crNumberOptional')}
                </label>
                <input
                  type="text"
                  value={editPartnerModal.crNumber}
                  onChange={(e) =>
                    setEditPartnerModal({ ...editPartnerModal, crNumber: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'contactPersonNameOptional')}
                </label>
                <input
                  type="text"
                  value={editPartnerModal.contactPersonName}
                  onChange={(e) =>
                    setEditPartnerModal({
                      ...editPartnerModal,
                      contactPersonName: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'contactPersonPhoneOptional')}
                </label>
                <input
                  type="text"
                  value={editPartnerModal.contactPersonPhone}
                  onChange={(e) =>
                    setEditPartnerModal({
                      ...editPartnerModal,
                      contactPersonPhone: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditPartnerModal(null)}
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
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'accountsTitle')}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-800">
              {subcontractorAccounts.length} {t(lang, 'subcontractorsTab')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {supplierAccounts.length} {t(lang, 'suppliersTab')}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(onCreateModuleReport || onOpenStudio) && (() => {
              const elig = computeReportEligibility(state);
              return (
                <ModuleReportsMenu
                  lang={lang}
                  items={[
                    ...(onCreateModuleReport
                      ? [
                          {
                            id: 'accounts-summary',
                            label: L('ملخص الحسابات والذمم', 'Accounts & Balances Summary'),
                            kind: 'report' as const,
                            disabled: !elig.moduleReports.accounts_summary.available,
                            onSelect: () => onCreateModuleReport('accounts_summary', 'accounts'),
                          },
                        ]
                      : []),
                    ...(onOpenStudio
                      ? [
                          {
                            id: 'contractor-letter',
                            label: L('إشعار استحقاق وكشف حساب مقاول', 'Contractor Payable Notice'),
                            kind: 'letter' as const,
                            disabled: !elig.contractorStatement.available,
                            onSelect: () =>
                              onOpenStudio({
                                kind: 'contractor_statement',
                                presetParty: activeSubcontractor?.name,
                                sourceTab: 'accounts',
                              }),
                          },
                          {
                            id: 'supplier-letter',
                            label: L('إشعار استحقاق وكشف حساب مورد', 'Supplier Payable Notice'),
                            kind: 'letter' as const,
                            disabled: !elig.supplierStatement.available,
                            onSelect: () =>
                              onOpenStudio({
                                kind: 'supplier_statement',
                                presetParty: activeSupplier?.name,
                                sourceTab: 'accounts',
                              }),
                          },
                          {
                            id: 'contractor-recovery',
                            label: L('مطالبة استرداد من مقاول', 'Recovery Claim to Contractor'),
                            kind: 'letter' as const,
                            disabled: !elig.contractorRecoveryClaim.available,
                            onSelect: () =>
                              onOpenStudio({
                                kind: 'contractor_recovery_claim',
                                presetParty: activeSubcontractor?.name,
                                sourceTab: 'accounts',
                              }),
                          },
                          {
                            id: 'supplier-recovery',
                            label: L('مطالبة استرداد من مورد', 'Recovery Claim to Supplier'),
                            kind: 'letter' as const,
                            disabled: !elig.supplierRecoveryClaim.available,
                            onSelect: () =>
                              onOpenStudio({
                                kind: 'supplier_recovery_claim',
                                presetParty: activeSupplier?.name,
                                sourceTab: 'accounts',
                              }),
                          },
                        ]
                      : []),
                  ]}
                />
              );
            })()}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAccountType('subcontractors');
                  setSelectedPartyName(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  accountType === 'subcontractors'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <HardHat className="w-3.5 h-3.5" />
                <span>
                  {t(lang, 'subcontractorsTab')} ({subcontractorAccounts.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountType('suppliers');
                  setSelectedPartyName(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  accountType === 'suppliers'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PackageCheck className="w-3.5 h-3.5" />
                <span>
                  {t(lang, 'suppliersTab')} ({supplierAccounts.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountType('client');
                  setSelectedPartyName(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  accountType === 'client'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>
                  {L('المالك (التحصيلات)', 'Client Collections')} ({clientReceipts.length})
                </span>
              </button>
            </div>
          </div>
        }
      />

      {/* Unified Summary KPI Strip */}
      {accountType === 'subcontractors' ? (
        <LedgerStatStrip
          items={[
            {
              label: t(lang, 'earnedValueIncl'),
              value: formatCurrency(subTotals.earnedIncl, currency),
              subValue: `${lang === 'ar' ? 'مستحق من الإنجاز الفعلي' : 'Earned from logged progress'}`,
            },
            {
              label: t(lang, 'paidToContractor'),
              value: formatCurrency(subTotals.paidIncl, currency),
              tone: 'emerald',
              progressPct:
                subTotals.earnedIncl > 0
                  ? round2((subTotals.paidIncl / subTotals.earnedIncl) * 100)
                  : 0,
            },
            ...(subTotals.retentionIncl > 0.005
              ? [
                  {
                    label: L('محتجزات ضمان', 'Retention held'),
                    value: formatCurrency(subTotals.retentionIncl, currency),
                    subValue: L('تُصرف بعد الاستلام النهائي', 'Payable after final handover'),
                  },
                ]
              : []),
            {
              label: t(lang, 'netBalanceDue'),
              value: formatCurrency(subTotals.balanceIncl, currency),
              tone: subTotals.balanceIncl > 0 ? 'red' : 'emerald',
            },
          ]}
        />
      ) : accountType === 'suppliers' ? (
        <LedgerStatStrip
          items={[
            {
              label: t(lang, 'totalBilledInclVat'),
              value: formatCurrency(supTotals.billedIncl, currency),
              subValue: `${lang === 'ar' ? 'إجمالي فواتير التوريد' : 'Total supply invoices'}`,
            },
            {
              label: t(lang, 'totalPaidToSuppliers'),
              value: formatCurrency(supTotals.paidIncl, currency),
              tone: 'emerald',
              progressPct:
                supTotals.billedIncl > 0
                  ? round2((supTotals.paidIncl / supTotals.billedIncl) * 100)
                  : 0,
            },
            {
              label: t(lang, 'netBalanceDue'),
              value: formatCurrency(supTotals.balanceIncl, currency),
              tone: supTotals.balanceIncl > 0 ? 'red' : 'emerald',
            },
          ]}
        />
      ) : (
        <LedgerStatStrip
          items={[
            {
              label: L('قيمة الأعمال المنجزة (شامل الضريبة)', 'Value of Work Executed (Incl. VAT)'),
              value: formatCurrency(clientSummary.totalGrossInclVat, currency),
              subValue: state.projectInfo.clientName || undefined,
            },
            {
              label: L('المحصّل من المالك', 'Collected from Client'),
              value: formatCurrency(clientSummary.totalCollectedInclVat, currency),
              tone: 'emerald',
              progressPct:
                clientSummary.totalGrossInclVat > 0
                  ? round2(
                      (clientSummary.totalCollectedInclVat / clientSummary.totalGrossInclVat) * 100
                    )
                  : 0,
            },
            {
              label: L('محتجزات واستردادات', 'Retention & recoveries'),
              value: formatCurrency(
                round2(
                  (state.projectInfo.contractTerms?.retentionReleased ? 0 : clientSummary.totalRetentionInclVat) +
                    clientSummary.totalAdvanceRecoveredInclVat
                ),
                currency
              ),
              subValue: L(
                `ضمان ${formatNumber(state.projectInfo.contractTerms?.retentionReleased ? 0 : clientSummary.totalRetentionInclVat)} · دفعة مقدمة مستردة ${formatNumber(clientSummary.totalAdvanceRecoveredInclVat)}`,
                `Retention ${formatNumber(state.projectInfo.contractTerms?.retentionReleased ? 0 : clientSummary.totalRetentionInclVat)} · advance recovered ${formatNumber(clientSummary.totalAdvanceRecoveredInclVat)}`
              ),
            },
            {
              label: L('المتبقي للتحصيل', 'Remaining Receivable'),
              value: formatCurrency(clientSummary.totalRemainingInclVat, currency),
              tone: clientSummary.totalRemainingInclVat > 0.01 ? 'amber' : 'emerald',
              subValue:
                clientSummary.advanceOutstandingInclVat > 0.005
                  ? L(
                      `دفعة مقدمة لم تُسترد بعد ${formatNumber(clientSummary.advanceOutstandingInclVat)}`,
                      `Advance not yet recovered ${formatNumber(clientSummary.advanceOutstandingInclVat)}`
                    )
                  : undefined,
            },
          ]}
        />
      )}

      {/* Subcontractor Directory OR Selected Subcontractor Statement */}

      {accountType === 'subcontractors' && !activeSubcontractor && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'subcontractor')}
                className="w-full ps-9 pe-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            {(() => {
              const firstOpenContractor =
                subcontractorAccounts.find((a) => a.netBalanceDueInclVat > 0.01) ?? subcontractorAccounts[0];
              if (!firstOpenContractor) return null;
              return (
                <button
                  type="button"
                  onClick={() =>
                    openSubPaymentModal(
                      firstOpenContractor.name,
                      firstOpenContractor.netBalanceDueInclVat
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap self-start"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t(lang, 'recordContractorPayment')}</span>
                </button>
              );
            })()}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'subcontractor')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'earnedValueIncl')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'paidToContractor')}</th>
                  {subTotals.retentionIncl > 0.005 && <th className="py-3 px-4 text-end">{L('محتجز ضمان', 'Retention')}</th>}
                  <th className="py-3 px-4 text-end">{t(lang, 'netBalanceDue')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubcontractors.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filteredSubcontractors.map((acc) => (
                    <tr
                      key={acc.name}
                      onClick={() => setSelectedPartyName(acc.name)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{acc.name}</div>
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(acc.earnedInclVat, currency)}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                        {formatCurrency(acc.paidInclVat, currency)}
                      </td>
                      {subTotals.retentionIncl > 0.005 && (
                        <td className="py-3.5 px-4 text-end font-mono-num text-slate-600 whitespace-nowrap">
                          {formatCurrency(acc.retentionInclVat, currency)}
                        </td>
                      )}
                      <td
                        className={`py-3.5 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                          acc.netBalanceDueInclVat < -0.01
                            ? 'text-red-700'
                            : acc.netBalanceDueInclVat > 0.01
                            ? 'text-violet-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(acc.netBalanceDueInclVat, currency)}
                      </td>
                      <td
                        className="py-3.5 px-4 text-end whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openSubPaymentModal(acc.name, Math.max(0, acc.netBalanceDueInclVat))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border ${
                              acc.netBalanceDueInclVat > 0.01
                                ? 'text-teal-800 bg-teal-50 border-teal-200 hover:bg-teal-100'
                                : 'text-slate-600 bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                            title={acc.netBalanceDueInclVat > 0.01 ? undefined : L('لا يوجد مستحق — ستُسجل كدفعة مقدمة', 'Nothing due — recorded as an advance')}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>{acc.netBalanceDueInclVat > 0.01 ? t(lang, 'addPaymentEntry') : L('دفعة مقدمة', 'Advance')}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Subcontractor Standalone Statement */}
      {accountType === 'subcontractors' && activeSubcontractor && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPartyName(null)}
                  className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  aria-label={t(lang, 'close')}
                >
                  <BackIcon className="w-4 h-4" />
                </button>
                <div>
                  <div className="text-xs text-slate-500">{t(lang, 'statementDetails')}</div>
                  <h3 className="text-base font-bold text-slate-900">{activeSubcontractor.name}</h3>
                  {(() => {
                    const summary = formatPartnerSummary(
                      findPartnerProfile(state, 'subcontractor', activeSubcontractor.name),
                      lang
                    );
                    return summary ? (
                      <div className="text-xs text-slate-500 font-mono-num mt-0.5">{summary}</div>
                    ) : null;
                  })()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditPartnerModal('subcontractor', activeSubcontractor.name)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'editPartnerDetails')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openSubPaymentModal(
                      activeSubcontractor.name,
                      Math.max(0, activeSubcontractor.netBalanceDueInclVat)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {activeSubcontractor.netBalanceDueInclVat > 0.01
                      ? t(lang, 'recordContractorPayment')
                      : L('دفعة مقدمة', 'Advance payment')}
                  </span>
                </button>
                {onOpenStudio && (
                  <button
                    type="button"
                    title={
                      activeSubcontractor.netBalanceDueInclVat > 0.01
                        ? undefined
                        : L('لا توجد مستحقات حالياً', 'No payable balance due')
                    }
                    onClick={() => {
                      if (activeSubcontractor.netBalanceDueInclVat <= 0.01) {
                        toast(L('لا توجد بيانات متاحة حالياً.', 'No data currently available.'), { type: 'info' });
                        return;
                      }
                      onOpenStudio({
                        kind: 'contractor_statement',
                        presetParty: activeSubcontractor.name,
                        sourceTab: 'accounts',
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg ${
                      activeSubcontractor.netBalanceDueInclVat > 0.01
                        ? 'text-white bg-slate-900 hover:bg-slate-800'
                        : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{L('إشعار استحقاق وكشف حساب', 'Payable Notice')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportSubcontractorStatement(activeSubcontractor)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{t(lang, 'exportStatementExcel')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'totalAssignedValueIncl')}</div>
                <div className="font-mono-num font-bold text-slate-900 mt-1">
                  {formatCurrency(activeSubcontractor.assignedInclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'earnedValueIncl')}</div>
                <div className="font-mono-num font-bold text-slate-900 mt-1">
                  {formatCurrency(activeSubcontractor.earnedInclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'paidToContractor')}</div>
                <div className="font-mono-num font-bold text-emerald-700 mt-1">
                  {formatCurrency(activeSubcontractor.paidInclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'netBalanceDue')}</div>
                <div
                  className={`font-mono-num font-bold mt-1 ${
                    activeSubcontractor.netBalanceDueInclVat > 0
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(activeSubcontractor.netBalanceDueInclVat, currency)}
                </div>
              </div>
            </div>
          </div>

          {/* Per-Phase Settlement Breakdown for this Contractor */}
          {(() => {
            const cSettlement = computeContractorSettlementSummary(state, activeSubcontractor.name);
            if (cSettlement.phases.length === 0) return null;
            return (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    {L('حالة استحقاق المراحل والدفعات', 'Phase Payables & Installments')}
                  </h4>
                  <span className="text-xs font-mono-num text-slate-500">
                    {cSettlement.eligiblePhases.length} / {cSettlement.phases.length}{' '}
                    {L('مرحلة مفتوحة', 'open')}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4 text-start">{L('المرحلة', 'Phase')}</th>
                        <th className="py-3 px-4 text-end">{L('المستحق', 'Earned')}</th>
                        {cSettlement.totalRetentionInclVat > 0.005 && (
                          <th className="py-3 px-4 text-end">{L('محتجز ضمان', 'Retention')}</th>
                        )}
                        <th className="py-3 px-4 text-end">{L('المدفوع', 'Paid')}</th>
                        <th className="py-3 px-4 text-end">{L('المتبقي', 'Remaining')}</th>
                        <th className="py-3 px-4 text-center">{L('الحالة', 'Status')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cSettlement.phases.map((ph) => (
                        <tr key={ph.phaseName}>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {ph.phaseName}
                            {ph.isPartialFollowUp && (
                              <span className="ms-2 inline-flex px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                                {formatInstallmentLabel(ph.nextInstallmentNumber, lang)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                            {formatCurrency(ph.earnedInclVat, currency)}
                          </td>
                          {cSettlement.totalRetentionInclVat > 0.005 && (
                            <td className="py-3 px-4 text-end font-mono-num text-slate-600 whitespace-nowrap">
                              {formatCurrency(ph.retentionInclVat, currency)}
                            </td>
                          )}
                          <td className="py-3 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                            {formatCurrency(ph.paidInclVat, currency)}
                          </td>
                          <td
                            className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                              ph.remainingInclVat > 0.01 ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatCurrency(ph.remainingInclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {ph.isSettled ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md">
                                <CheckCircle2 className="w-3 h-3" />
                                {L('مسددة بالكامل', 'Paid in Full')}
                              </span>
                            ) : ph.isPartialFollowUp ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                                <Clock className="w-3 h-3" />
                                {L('سداد جزئي', 'Partially Paid')}
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 text-[11px] font-semibold text-slate-700 bg-slate-100 rounded-md">
                                {L('مستحقة للصرف', 'Unpaid')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-end whitespace-nowrap">
                            {!ph.isSettled && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openSubPaymentModal(
                                      activeSubcontractor.name,
                                      ph.remainingInclVat,
                                      ph.phaseName
                                    )
                                  }
                                  className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                                >
                                  {L('سداد', 'Pay')}
                                </button>
                                {onOpenStudio && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenStudio({
                                        kind: 'contractor_statement',
                                        presetParty: activeSubcontractor.name,
                                        presetPhase: ph.phaseName,
                                        sourceTab: 'accounts',
                                      })
                                    }
                                    className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                                  >
                                    {L('إشعار استحقاق', 'Notice')}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* Assigned BOQ Items Breakdown */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h4 className="text-sm font-bold text-slate-900">{t(lang, 'navBoq')}</h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-start">{t(lang, 'boqItem')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'allocatedQtyLabel')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'laborUnitRate')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'cumulativeExecuted')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'earnedValueIncl')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'paidAmount')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeSubcontractor.assignedItems.map((row) => (
                    <tr key={row.boqItemId}>
                      <td className="py-3 px-4 min-w-[180px]">
                        <div className="font-semibold text-slate-900">{row.description}</div>
                        <div className="text-[11px] font-mono-num text-slate-400">{row.itemCode}</div>
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                        {formatNumber(row.allocatedQty, 0)} {row.unit}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                        {formatCurrency(row.unitRateExclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num font-medium whitespace-nowrap">
                        {formatNumber(row.executedQty)} {row.unit}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(row.earnedInclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num font-medium text-emerald-700 whitespace-nowrap">
                        {formatCurrency(row.paidInclVat, currency)}
                      </td>
                      <td
                        className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                          row.remainingInclVat > 0.01 ? 'text-violet-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(row.remainingInclVat, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Chronological Ledger: Progress Measurements & Payments */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h4 className="text-sm font-bold text-slate-900">{t(lang, 'transactionsHistory')}</h4>
            </div>
            <div className="overflow-x-auto">
              {(() => {
                const measurements = state.progressMeasurements.filter(
                  (pm) => pm.subcontractorName === activeSubcontractor.name
                );
                const payments = subcontractorPayments.filter(
                  (p) => p.subcontractorName === activeSubcontractor.name
                );
                type LedgerEntry = {
                  id: string;
                  date: string;
                  kind: 'measurement' | 'payment';
                  itemTitle: string;
                  itemCode?: string;
                  desc: string;
                  earnedIncl: number;
                  paidIncl: number;
                };
                const rawEntries: LedgerEntry[] = [
                  ...measurements.map((pm) => {
                    const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
                    const earnedIncl = getMeasurementPayable(state, pm).incl;
                    return {
                      id: pm.id,
                      date: pm.date,
                      kind: 'measurement' as const,
                      itemTitle: boq
                        ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || boq.itemCode
                        : '—',
                      itemCode: boq?.itemCode,
                      desc: `${pm.phaseName} · ${formatNumber(pm.newlyExecutedQty)} ${boq?.unit ?? ''}`,
                      earnedIncl,
                      paidIncl: 0,
                    };
                  }),
                  ...payments.map((p) => {
                    const boq = p.boqItemId
                      ? state.boqItems.find((b) => b.id === p.boqItemId)
                      : undefined;
                    return {
                      id: p.id,
                      date: p.date,
                      kind: 'payment' as const,
                      itemTitle: boq
                        ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || boq.itemCode
                        : L('دفعة عامة (على الحساب)', 'General (On Account)'),
                      itemCode: boq?.itemCode,
                      desc: p.note || (lang === 'ar' ? 'دفعة للمقاول' : 'Contractor Payment'),
                      earnedIncl: 0,
                      paidIncl: p.amountInclVat,
                    };
                  }),
                ].sort((a, b) => a.date.localeCompare(b.date));

                let running = 0;
                const rowsWithRunning = rawEntries.map((entry) => {
                  running = round2(running + entry.earnedIncl - entry.paidIncl);
                  return { ...entry, running };
                });

                return (
                  <table className="w-full text-sm text-start border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                        <th className="py-3 px-4 text-start">{t(lang, 'boqItem')}</th>
                        <th className="py-3 px-4 text-start">{t(lang, 'description')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'earnedValueIncl')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'paidToContractor')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'netBalanceDue')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rowsWithRunning.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                            {t(lang, 'noData')}
                          </td>
                        </tr>
                      ) : (
                        rowsWithRunning.map((row) => (
                          <tr key={row.id}>
                            <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                              {row.date}
                            </td>
                            <td className="py-3 px-4 min-w-[160px]">
                              <div className="font-semibold text-slate-900 text-xs sm:text-sm leading-snug">
                                {row.itemTitle}
                              </div>
                              {row.itemCode && (
                                <div className="text-[10px] font-mono-num text-slate-400">
                                  {row.itemCode}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-800">{row.desc}</td>
                            <td className="py-3 px-4 text-end font-mono-num text-slate-900 whitespace-nowrap">
                              {row.earnedIncl > 0
                                ? formatCurrency(row.earnedIncl, currency)
                                : '—'}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num text-emerald-700 font-medium whitespace-nowrap">
                              {row.paidIncl > 0 ? formatCurrency(row.paidIncl, currency) : '—'}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num font-bold text-slate-900 whitespace-nowrap">
                              {formatCurrency(row.running, currency)}
                            </td>
                            <td className="py-3 px-4 text-end">
                              {row.kind === 'payment' && (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const p = subcontractorPayments.find((x) => x.id === row.id);
                                      if (p) openEditSubPayment(p);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-teal-800 rounded"
                                    aria-label={L('تعديل', 'Edit')}
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await confirm({
                                        title: L('حذف هذه الدفعة؟', 'Delete this payment?'),
                                        message: `${row.date} · ${formatCurrency(row.paidIncl, currency)}`,
                                        confirmLabel: L('حذف', 'Delete'),
                                        danger: true,
                                      });
                                      if (ok) onDeleteSubcontractorPayment(row.id);
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-red-700 rounded"
                                    aria-label={t(lang, 'delete')}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Supplier Directory OR Selected Supplier Statement */}

      {accountType === 'suppliers' && !activeSupplier && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'supplier')}
                className="w-full ps-9 pe-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'supplier')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'totalBilledInclVat')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'totalPaidToSuppliers')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'netBalanceDue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((acc) => (
                    <tr
                      key={acc.name}
                      onClick={() => setSelectedPartyName(acc.name)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{acc.name}</div>
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-num font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(acc.totalInclVat, currency)}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                        {formatCurrency(acc.paidInclVat, currency)}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                          acc.netBalanceDueInclVat > 0.01 ? 'text-violet-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(acc.netBalanceDueInclVat, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Supplier Standalone Statement */}
      {accountType === 'suppliers' && activeSupplier && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPartyName(null)}
                  className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  aria-label={t(lang, 'close')}
                >
                  <BackIcon className="w-4 h-4" />
                </button>
                <div>
                  <div className="text-xs text-slate-500">{t(lang, 'statementDetails')}</div>
                  <h3 className="text-base font-bold text-slate-900">{activeSupplier.name}</h3>
                  {(() => {
                    const summary = formatPartnerSummary(
                      findPartnerProfile(state, 'supplier', activeSupplier.name),
                      lang
                    );
                    return summary ? (
                      <div className="text-xs text-slate-500 font-mono-num mt-0.5">{summary}</div>
                    ) : null;
                  })()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start">
                <button
                  type="button"
                  onClick={() => openEditPartnerModal('supplier', activeSupplier.name)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'editPartnerDetails')}</span>
                </button>
                {activeSupplier.netBalanceDueInclVat > 0.005 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLumpSupplier(activeSupplier.name);
                      setLumpDate(todayLocal());
                      setLumpAmount('');
                      setLumpNote('');
                      setFormError(null);
                      setSavedNotice(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{L('دفعة على الحساب', 'Payment on account')}</span>
                  </button>
                )}
                {onOpenStudio && (
                  <button
                    type="button"
                    title={
                      activeSupplier.netBalanceDueInclVat > 0.01
                        ? undefined
                        : L('لا توجد مستحقات حالياً', 'No payable balance due')
                    }
                    onClick={() => {
                      if (activeSupplier.netBalanceDueInclVat <= 0.01) {
                        toast(L('لا توجد بيانات متاحة حالياً.', 'No data currently available.'), { type: 'info' });
                        return;
                      }
                      onOpenStudio({
                        kind: 'supplier_statement',
                        presetParty: activeSupplier.name,
                        sourceTab: 'accounts',
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg ${
                      activeSupplier.netBalanceDueInclVat > 0.01
                        ? 'text-white bg-slate-900 hover:bg-slate-800'
                        : 'text-slate-400 bg-slate-50 border border-slate-200 cursor-not-allowed'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{L('إشعار استحقاق وكشف حساب', 'Payable Notice')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportSupplierStatement(activeSupplier)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{t(lang, 'exportStatementExcel')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'exclVat')}</div>
                <div className="font-mono-num font-bold text-slate-900 mt-1">
                  {formatCurrency(activeSupplier.totalExclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'totalBilledInclVat')}</div>
                <div className="font-mono-num font-bold text-slate-900 mt-1">
                  {formatCurrency(activeSupplier.totalInclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'totalPaidToSuppliers')}</div>
                <div className="font-mono-num font-bold text-emerald-700 mt-1">
                  {formatCurrency(activeSupplier.paidInclVat, currency)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-slate-500">{t(lang, 'netBalanceDue')}</div>
                <div
                  className={`font-mono-num font-bold mt-1 ${
                    activeSupplier.netBalanceDueInclVat > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(activeSupplier.netBalanceDueInclVat, currency)}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h4 className="text-sm font-bold text-slate-900">{t(lang, 'transactionsHistory')}</h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-start">{t(lang, 'deliveryDate')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'boqItem')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'material')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'deliveredQty')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'inclVat')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'paidAmount')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'paymentStatus')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplyMetrics.filter((sm) => sm.delivery.supplierName === activeSupplier.name)
                    .length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                        {t(lang, 'noData')}
                      </td>
                    </tr>
                  ) : (
                    supplyMetrics
                      .filter((sm) => sm.delivery.supplierName === activeSupplier.name)
                      .map((sm) => (
                        <React.Fragment key={sm.delivery.id}>
                          <tr>
                            <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                              {sm.delivery.date}
                            </td>
                            <td className="py-3 px-4 min-w-[160px]">
                              <div className="font-semibold text-slate-900 text-xs sm:text-sm leading-snug">
                                {sm.boqItem
                                  ? (lang === 'ar'
                                      ? sm.boqItem.descriptionAr
                                      : sm.boqItem.descriptionEn) || sm.boqItem.itemCode
                                  : '—'}
                              </div>
                              {sm.boqItem?.itemCode && (
                                <div className="text-[10px] font-mono-num text-slate-400">
                                  {sm.boqItem.itemCode}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-800">
                              {sm.material?.materialName ?? '—'}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                              {formatNumber(sm.delivery.deliveredQty)} {sm.material?.unit}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num font-medium whitespace-nowrap">
                              {formatCurrency(sm.totalInclVat, currency)}
                            </td>
                            <td className="py-3 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                              {formatCurrency(sm.paidAmountInclVat, currency)}
                            </td>
                            <td
                              className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                                sm.remainingBalanceInclVat <= 0.01
                                  ? 'text-emerald-700'
                                  : sm.paymentStatus === 'Partially Paid'
                                  ? 'text-violet-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {formatCurrency(sm.remainingBalanceInclVat, currency)}
{sm.overpaidInclVat > 0.01 && (<div className="text-[11px] font-semibold text-amber-700">{lang === 'ar' ? 'دفعة زائدة' : 'Overpaid'} {formatCurrency(sm.overpaidInclVat, currency)}</div>)}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                                {sm.paymentStatus === 'Paid in Full' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                                )}
                                <span>
                                  {sm.paymentStatus === 'Paid in Full'
                                    ? t(lang, 'paidInFull')
                                    : sm.paymentStatus === 'Partially Paid'
                                    ? t(lang, 'partiallyPaid')
                                    : t(lang, 'unpaid')}
                                </span>
                              </span>
                            </td>
                            <td className="py-3 px-4 text-end whitespace-nowrap">
                              {sm.remainingBalanceInclVat > 0.05 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openSupplierInvoicePay(
                                      sm.delivery.id,
                                      sm.remainingBalanceInclVat
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>{t(lang, 'addPaymentEntry')}</span>
                                </button>
                              )}
                            </td>
                          </tr>
                          {sm.delivery.payments.map((p) => (
                            <tr key={p.id} className="bg-slate-50/70 text-xs">
                              <td className="py-2 px-4 font-mono-num text-slate-500">↳ {p.date}</td>
                              <td colSpan={4} className="py-2 px-4 text-slate-600">
                                {p.note || t(lang, 'managePayments')}
                              </td>
                              <td className="py-2 px-4 text-end font-mono-num font-semibold text-emerald-700">
                                {formatCurrency(p.amountInclVat, currency)}
                              </td>
                              <td colSpan={2} />
                              <td className="py-2 px-4 text-end">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditSupplierPayment(sm.delivery.id, p)}
                                    className="p-1 text-slate-500 hover:text-teal-800"
                                    aria-label={L('تعديل', 'Edit')}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await confirm({
                                        title: L('حذف هذه الدفعة؟', 'Delete this payment?'),
                                        message: `${p.date} · ${formatCurrency(p.amountInclVat, currency)}`,
                                        confirmLabel: L('حذف', 'Delete'),
                                        danger: true,
                                      });
                                      if (ok) onDeleteSupplyPayment(sm.delivery.id, p.id);
                                    }}
                                    className="p-1 text-slate-400 hover:text-red-700"
                                    aria-label={t(lang, 'delete')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </React.Fragment>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Equipment Rentals Section for this Supplier/Lessor (if any) */}
          {(() => {
            const supplierRentals = rentalMetrics.filter(
              (rm) => rm.rental.lessorName === activeSupplier.name
            );
            if (supplierRentals.length === 0) return null;
            return (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-teal-700" />
                    <h4 className="text-sm font-bold text-slate-900">
                      {L('تأجير المعدات', 'Equipment Rentals')}
                    </h4>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('supply')}
                      className="text-xs font-semibold text-teal-800 hover:underline"
                    >
                      {L('إدارة المعدات والدفعات', 'Manage rentals & payments')}
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4 text-start">{L('المعدة', 'Equipment')}</th>
                        <th className="py-3 px-4 text-start">{L('الفترة', 'Period')}</th>
                        <th className="py-3 px-4 text-end">{L('الأيام', 'Days')}</th>
                        <th className="py-3 px-4 text-end">{L('السعر اليومي', 'Daily Rate')}</th>
                        <th className="py-3 px-4 text-end">{L('المستحق (شامل)', 'Accrued Incl.')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'paidAmount')}</th>
                        <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplierRentals.map((rm) => (
                        <tr key={rm.rental.id}>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            <div>{rm.rental.equipmentName}</div>
                            <div className="text-[11px] font-normal text-slate-500">
                              {rm.isActive
                                ? L('بالموقع حالياً (العداد نشط)', 'On site (active)')
                                : L('مُعادة للمؤجّر', 'Returned')}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                            {rm.rental.startDate} → {rm.rental.returnDate || L('اليوم', 'Today')}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                            {rm.activeDays} {L('يوم', 'd')}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                            {formatCurrency(rm.dailyRateExclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrency(rm.totalInclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                            {formatCurrency(rm.paidAmountInclVat, currency)}
                          </td>
                          <td className="py-3 px-4 text-end font-mono-num font-bold text-red-700 whitespace-nowrap">
                            {formatCurrency(rm.remainingBalanceInclVat, currency)}
{rm.overpaidInclVat > 0.01 && (<div className="text-[11px] font-semibold text-amber-700">{lang === 'ar' ? 'دفعة زائدة' : 'Overpaid'} {formatCurrency(rm.overpaidInclVat, currency)}</div>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Client Collections (المالك وتحصيلات المستخلصات) */}
      {accountType === 'client' && (
        <div className="space-y-6">
          {/* Phases Settlement Status */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm font-bold text-slate-900">
                {L('مراحل المستخلصات وحالة التحصيل من المالك', 'Client Claim Phases & Collection Status')}
              </h4>
              {clientSummary.totalRemainingInclVat > 0.01 && (
                <button
                  type="button"
                  onClick={() => openNewClientReceipt()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{L('تسجيل دفعة محصّلة من المالك', 'Record Client Collection')}</span>
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-start">{L('المرحلة', 'Phase')}</th>
                    <th className="py-3 px-4 text-end">{L('قيمة المرحلة (شامل)', 'Phase Value (Incl.)')}</th>
                    {clientSummary.totalRetentionInclVat > 0.005 && (
                      <th className="py-3 px-4 text-end">{L('محتجز ضمان', 'Retention')}</th>
                    )}
                    {clientSummary.totalAdvanceRecoveredInclVat > 0.005 && (
                      <th className="py-3 px-4 text-end">{L('استرداد الدفعة المقدمة', 'Advance Recovery')}</th>
                    )}
                    <th className="py-3 px-4 text-end">{L('الصافي المستحق', 'Net Due')}</th>
                    <th className="py-3 px-4 text-end">{L('المحصّل', 'Collected')}</th>
                    <th className="py-3 px-4 text-end">{L('المتبقي', 'Remaining')}</th>
                    <th className="py-3 px-4 text-center">{L('الحالة', 'Status')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientSummary.phases.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                        {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
                      </td>
                    </tr>
                  ) : (
                    clientSummary.phases.map((ph) => (
                      <tr key={ph.phaseName}>
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {ph.phaseName}
                          {ph.isPartialFollowUp && (
                            <span className="ms-2 inline-flex px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-md">
                              {formatInstallmentLabel(ph.nextInstallmentNumber, lang)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                          {formatCurrency(ph.grossInclVat, currency)}
                        </td>
                        {clientSummary.totalRetentionInclVat > 0.005 && (
                          <td className="py-3 px-4 text-end font-mono-num text-slate-600 whitespace-nowrap">
                            {formatCurrency(ph.retentionInclVat, currency)}
                          </td>
                        )}
                        {clientSummary.totalAdvanceRecoveredInclVat > 0.005 && (
                          <td className="py-3 px-4 text-end font-mono-num text-slate-600 whitespace-nowrap">
                            {formatCurrency(ph.advanceRecoveryInclVat, currency)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrency(ph.netInclVat, currency)}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num text-emerald-700 whitespace-nowrap">
                          {formatCurrency(ph.collectedInclVat, currency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                            ph.remainingInclVat > 0.01 ? 'text-violet-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(ph.remainingInclVat, currency)}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {ph.isSettled ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
                              <CheckCircle2 className="w-3 h-3 text-slate-500" />
                              {L('محصّلة بالكامل', 'Collected in Full')}
                            </span>
                          ) : ph.isPartialFollowUp ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
                              <Clock className="w-3 h-3 text-slate-500" />
                              {L('تحصيل جزئي', 'Partially Collected')}
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
                              {L('معلقة للتحصيل', 'Pending Collection')}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-end whitespace-nowrap">
                          {!ph.isSettled && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openNewClientReceipt(ph.phaseName)}
                                className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                              >
                                {L('تحصيل دفعة', 'Record Receipt')}
                              </button>
                              {onOpenStudio && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenStudio({
                                      kind: 'client_claim',
                                      presetPhase: ph.phaseName,
                                      sourceTab: 'accounts',
                                    })
                                  }
                                  className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md"
                                >
                                  {L('مطالبة مستخلص', 'Claim Letter')}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recorded Client Receipts Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h4 className="text-sm font-bold text-slate-900">
                {L('سجل الدفعات المحصّلة من المالك', 'Client Receipts Ledger')}
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-start">{L('التاريخ', 'Date')}</th>
                    <th className="py-3 px-4 text-start">{L('المرجع', 'Serial')}</th>
                    <th className="py-3 px-4 text-start">{L('المرحلة', 'Phase')}</th>
                    <th className="py-3 px-4 text-end">{L('المبلغ المحصّل', 'Amount')}</th>
                    <th className="py-3 px-4 text-start">{L('ملاحظة', 'Note')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clientReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                        {L('لا توجد بيانات متاحة حالياً', 'No data currently available')}
                      </td>
                    </tr>
                  ) : (
                    clientReceipts.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs text-slate-500 whitespace-nowrap">
                          {r.serialNo || '—'}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {r.phaseName || L('تحصيل عام (تراكمي)', 'General (Cumulative)')}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                          {formatCurrency(r.amountInclVat, currency)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{r.note || '—'}</td>
                        <td className="py-3 px-4 text-end whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditClientReceipt(r)}
                              className="p-1 text-slate-400 hover:text-teal-700"
                              aria-label={L('تعديل', 'Edit')}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await confirm({
                                  title: L('حذف دفعة التحصيل؟', 'Delete collection?'),
                                  message: L(
                                    'تأكيد حذف هذه الدفعة؟',
                                    'Confirm deleting this collection?'
                                  ),
                                  danger: true,
                                });
                                if (ok) onDeleteClientReceipt(r.id);
                              }}
                              className="p-1 text-slate-400 hover:text-red-700"
                              aria-label={t(lang, 'delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <QuickPartnerModal
        open={quickPartnerRole !== null}
        role={quickPartnerRole ?? 'subcontractor'}
        lang={lang}
        onClose={() => setQuickPartnerRole(null)}
        onSavePartner={(partner) => {
          onSavePartner(partner);
          setQuickPartnerRole(null);
        }}
      />
      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
    </div>
  );
}
