import {
  Building2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  FileDiff,
  Percent,
  Plus,
  Save,
  Search,
  Settings2,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  ActiveTab,
  AlertActionTarget,
  BoqItem,
  LaborSplit,
  Language,
  MaterialRecipeItem,
  PartnerEntityType,
  PartnerProfile,
  ProjectInfo,
  ProjectMode,
  ProjectState,
  ScopeType,
  VariationOrder,
} from '../types';
import {
  computeAllBoqMetrics,
  getDirectCostPct,
  formatCurrency,
  formatNumber,
  getEffectiveLaborUnitRate,
  getLaborCeilingBreakdown,
  isLaborRateAuto,
  isLaborRateAwaitingMaterials,
  nextBoqItemCode,
  round2,
  formatUnitPrice,
  lineAmounts,
} from '../utils/calculations';
import {
  computeBoqItemImpactPreview,
  computeBulkAssignImpactPreview,
  computeMaterialRecipeImpactPreview,
} from '../utils/impactPreview';
import { getBoqUnitOptions, getMaterialUnitOptions } from '../utils/categories';
import { findPartnerProfile, getKnownPartnerNames } from '../utils/partners';
import { buildBoqItemBrief } from '../utils/briefBuilders';
import { PartnerPicker } from './PartnerPicker';
import { FocusedEntryView, HeaderAction, LedgerStatStrip, SectionHeader } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';
import { useDeleteGuard, useWorkflowGate } from './ui/WorkflowGate';
import { isBudgetReady } from '../utils/workflowRules';
import { ImpactPreviewCard } from './ui/ImpactPreviewCard';
import { computeReportEligibility } from '../utils/reportEligibility';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { NumberInput } from './ui/NumberInput';
import { PriceInput } from './ui/PriceInput';
import { VariationOrdersDrawer } from './VariationOrdersDrawer';

interface BoqModuleProps {
  state: ProjectState;
  lang: Language;
  onUpdateProjectInfo: (info: ProjectInfo) => void;
  onSaveBoqItem: (item: BoqItem) => void;
  onDeleteBoqItem: (id: string) => void;
  onSaveMaterial: (mat: MaterialRecipeItem) => void;
  onDeleteMaterial: (id: string) => void;
  onSavePartner: (partner: PartnerProfile) => void;
  onBulkAssign: (payload: {
    boqItemIds: string[];
    subcontractorName?: string;
    laborUnitRate?: number;
    laborSplits?: LaborSplit[];
    clearSplits?: boolean;
    supplierName?: string;
    applyToMaterials: boolean;
    newSubcontractorProfile?: PartnerProfile;
    newSupplierProfile?: PartnerProfile;
  }) => void;
  onCreateModuleReport?: (kind: 'boq_profitability' | 'materials_plan', sourceTab: ActiveTab) => void;
  onOpenBudgetPolicy?: () => void;
  onSaveVariationOrder?: (vo: VariationOrder) => void;
  onDeleteVariationOrder?: (id: string) => void;
  onApplyVariationOrder?: (id: string) => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

type DraftMat = { id: string; materialName: string; unit: string; totalQty: string; priceExcl: number; supplier?: string };

const EMPTY_BOQ_ITEM: Omit<BoqItem, 'id'> = {
  itemCode: '',
  descriptionAr: '',
  descriptionEn: '',
  scopeType: 'Supply & Install',
  unit: '',
  contractQty: 0,
  sellRateExclVat: 0,
  laborSubcontractorName: '',
  laborUnitRate: 0,
  laborRateMode: 'auto',
  primarySupplierName: '',
  pettyCashUnitAllowance: 0,
};

export function BoqModule({
  state,
  lang,
  onUpdateProjectInfo,
  onSaveBoqItem,
  onDeleteBoqItem,
  onSaveMaterial,
  onDeleteMaterial,
  onSavePartner,
  onBulkAssign,
  onCreateModuleReport,
  onOpenBudgetPolicy,
  onSaveVariationOrder,
  onDeleteVariationOrder,
  onApplyVariationOrder,
  initialAction,
  onConsumeAction,
}: BoqModuleProps) {
  const { confirm, toast } = useFeedback();
  const isDeleteBlocked = useDeleteGuard();
  const gate = useWorkflowGate();
  const budgetReady = isBudgetReady(state);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);
  const [voDrawerOpen, setVoDrawerOpen] = useState(false);

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    'boq-2': true,
  });

  const [boqModalOpen, setBoqModalOpen] = useState(false);
  const [editingBoq, setEditingBoq] = useState<BoqItem | null>(null);
  const [boqForm, setBoqForm] = useState<Omit<BoqItem, 'id'>>(EMPTY_BOQ_ITEM);

  // Quick Assignment Modal State
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetIds, setAssignTargetIds] = useState<string[]>([]);
  const [assignSubMode, setAssignSubMode] = useState<'existing' | 'new'>('new');
  const [assignSubcontractor, setAssignSubcontractor] = useState('');
  const [newSubEntityType, setNewSubEntityType] = useState<PartnerEntityType>('individual');
  const [newSubName, setNewSubName] = useState('');
  const [newSubNationalId, setNewSubNationalId] = useState('');
  const [newSubMobile, setNewSubMobile] = useState('');
  const [newSubCrNumber, setNewSubCrNumber] = useState('');
  const [newSubContactName, setNewSubContactName] = useState('');
  const [newSubContactPhone, setNewSubContactPhone] = useState('');

  const [assignLaborRate, setAssignLaborRate] = useState('');
  const [assignUseSplits, setAssignUseSplits] = useState(false);
  const [assignSplits, setAssignSplits] = useState<LaborSplit[]>([]);

  const [assignSupMode, setAssignSupMode] = useState<'existing' | 'new'>('new');
  const [assignSupplier, setAssignSupplier] = useState('');
  const [newSupEntityType, setNewSupEntityType] = useState<PartnerEntityType>('company');
  const [newSupName, setNewSupName] = useState('');
  const [newSupNationalId, setNewSupNationalId] = useState('');
  const [newSupMobile, setNewSupMobile] = useState('');
  const [newSupCrNumber, setNewSupCrNumber] = useState('');
  const [newSupContactName, setNewSupContactName] = useState('');
  const [newSupContactPhone, setNewSupContactPhone] = useState('');

  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignToMaterials, setAssignToMaterials] = useState(true);

  const [materialDrawerState, setMaterialDrawerState] = useState<{
    open: boolean;
    boqItemId: string;
    editingMatId: string | null;
  }>({ open: false, boqItemId: '', editingMatId: null });
  const [matQtyMode, setMatQtyMode] = useState<'total' | 'per_unit'>('total');
  /** Materials typed inside the item form: the item's breakdown into labor and materials */
  const [draftMats, setDraftMats] = useState<DraftMat[]>([]);
  const [matDrawerForm, setMatDrawerForm] = useState({
    materialName: '',
    unit: '',
    totalQty: 0,
    qtyPerBoqUnit: 0,
    approvedUnitPriceExclVat: 0,
    assignedSupplierName: '',
  });


  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  /** Unit prices are shown VAT-inclusive */
  const P = (excl: number) => formatUnitPrice(excl, vatRate);
  /** Computed unit amounts (averages, totals per unit), inclusive, 2 decimals */
  const M = (excl: number) => formatNumber(round2(excl * (1 + vatRate)));
  const allMetrics = computeAllBoqMetrics(state);

  const knownContractors = useMemo(
    () => getKnownPartnerNames(state, 'subcontractor'),
    [state]
  );

  const knownSuppliers = useMemo(
    () => getKnownPartnerNames(state, 'supplier'),
    [state]
  );

  const filteredMetrics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allMetrics.filter((m) => {
      if (q) {
        const splitNames = (m.boqItem.laborSplits ?? [])
          .map((sp) => sp.subcontractorName)
          .join(' ');
        const hay = `${m.boqItem.itemCode} ${m.boqItem.descriptionAr} ${m.boqItem.descriptionEn} ${m.boqItem.primarySupplierName} ${m.boqItem.laborSubcontractorName} ${splitNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allMetrics, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredMetrics.map((m) => m.boqItem.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
    }
  };

  const openAssignModal = (ids: string[]) => {
    const targetIds = ids.length > 0 ? ids : state.boqItems.map((b) => b.id);
    if (targetIds.length === 0) return;
    setAssignTargetIds(targetIds);
    setAssignError(null);

    // Reset inline new partner forms
    setNewSubEntityType('individual');
    setNewSubName('');
    setNewSubNationalId('');
    setNewSubMobile('');
    setNewSubCrNumber('');
    setNewSubContactName('');
    setNewSubContactPhone('');

    setNewSupEntityType('company');
    setNewSupName('');
    setNewSupNationalId('');
    setNewSupMobile('');
    setNewSupCrNumber('');
    setNewSupContactName('');
    setNewSupContactPhone('');

    if (targetIds.length === 1) {
      const single = state.boqItems.find((b) => b.id === targetIds[0]);
      setAssignSubcontractor(single?.laborSubcontractorName ?? '');
      setAssignSubMode(
        single?.laborSubcontractorName && knownContractors.length > 0 ? 'existing' : 'new'
      );
      // An automatic rate is left blank so assigning a contractor does not fix it
      setAssignLaborRate(single && !isLaborRateAuto(state, single) ? String(single.laborUnitRate) : '');
      const existingSplits = single?.laborSplits ?? [];
      setAssignUseSplits(existingSplits.length > 0);
      setAssignSplits(
        existingSplits.length > 0
          ? existingSplits.map((sp) => ({ ...sp }))
          : single
          ? [
              {
                id: `split-${Date.now()}-1`,
                subcontractorName: single.laborSubcontractorName,
                allocatedQty: single.contractQty,
                laborUnitRate: single.laborUnitRate,
              },
            ]
          : []
      );
      const existingSup =
        single && single.scopeType !== 'Labor Only' ? single.primarySupplierName : '';
      setAssignSupplier(existingSup);
      setAssignSupMode(existingSup && knownSuppliers.length > 0 ? 'existing' : 'new');
    } else {
      setAssignSubcontractor('');
      setAssignSubMode(knownContractors.length > 0 ? 'existing' : 'new');
      setAssignLaborRate('');
      setAssignUseSplits(false);
      setAssignSplits([]);
      setAssignSupplier('');
      setAssignSupMode(knownSuppliers.length > 0 ? 'existing' : 'new');
    }
    setAssignToMaterials(true);
    setAssignModalOpen(true);
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAssignError(null);
    const isSingle = assignTargetIds.length === 1;
    const validSplits = assignSplits.filter((sp) => sp.subcontractorName.trim() !== '');

    let resolvedSubName: string | undefined;
    let newSubProfile: PartnerProfile | undefined;

    if (!assignUseSplits || !isSingle) {
      if (assignSubMode === 'new') {
        const hasOptionalSub =
          newSubNationalId.trim() ||
          newSubMobile.trim() ||
          newSubCrNumber.trim() ||
          newSubContactName.trim() ||
          newSubContactPhone.trim();
        if (hasOptionalSub && !newSubName.trim()) {
          setAssignError(
            lang === 'ar'
              ? 'يرجى إدخال اسم المقاول الجديد (حقل إلزامي).'
              : 'Please enter the new contractor name (required).'
          );
          return;
        }
        if (newSubName.trim()) {
          resolvedSubName = newSubName.trim();
          newSubProfile = {
            id: `partner-sub-${Date.now()}`,
            role: 'subcontractor',
            entityType: newSubEntityType,
            name: resolvedSubName,
            ...(newSubEntityType === 'individual'
              ? {
                  nationalId: newSubNationalId.trim() || undefined,
                  mobile: newSubMobile.trim() || undefined,
                }
              : {
                  crNumber: newSubCrNumber.trim() || undefined,
                  contactPersonName: newSubContactName.trim() || undefined,
                  contactPersonPhone: newSubContactPhone.trim() || undefined,
                }),
          };
        }
      } else {
        resolvedSubName = assignSubcontractor.trim() || undefined;
      }
    } else {
      resolvedSubName = validSplits[0]?.subcontractorName.trim() || undefined;
    }

    let resolvedSupName: string | undefined;
    let newSupProfile: PartnerProfile | undefined;

    if (assignSupMode === 'new') {
      const hasOptionalSup =
        newSupNationalId.trim() ||
        newSupMobile.trim() ||
        newSupCrNumber.trim() ||
        newSupContactName.trim() ||
        newSupContactPhone.trim();
      if (hasOptionalSup && !newSupName.trim()) {
        setAssignError(
          lang === 'ar'
            ? 'يرجى إدخال اسم المورد الجديد (حقل إلزامي).'
            : 'Please enter the new supplier name (required).'
        );
        return;
      }
      if (newSupName.trim()) {
        resolvedSupName = newSupName.trim();
        newSupProfile = {
          id: `partner-sup-${Date.now() + 1}`,
          role: 'supplier',
          entityType: newSupEntityType,
          name: resolvedSupName,
          ...(newSupEntityType === 'individual'
            ? {
                nationalId: newSupNationalId.trim() || undefined,
                mobile: newSupMobile.trim() || undefined,
              }
            : {
                crNumber: newSupCrNumber.trim() || undefined,
                contactPersonName: newSupContactName.trim() || undefined,
                contactPersonPhone: newSupContactPhone.trim() || undefined,
              }),
        };
      }
    } else {
      resolvedSupName = assignSupplier.trim() || undefined;
    }

    onBulkAssign({
      boqItemIds: assignTargetIds,
      subcontractorName: resolvedSubName,
      laborUnitRate:
        !assignUseSplits && assignLaborRate.trim() !== ''
          ? Math.max(0, Number(assignLaborRate) || 0)
          : undefined,
      laborSplits: isSingle && assignUseSplits && validSplits.length > 0 ? validSplits : undefined,
      clearSplits: isSingle && !assignUseSplits,
      supplierName: resolvedSupName,
      applyToMaterials: assignToMaterials,
      newSubcontractorProfile: newSubProfile,
      newSupplierProfile: newSupProfile,
    });
    setAssignModalOpen(false);
    setSelectedIds([]);
  };

  const openAddBoq = () => {
    setEditingBoq(null);
    setBoqForm({
      ...EMPTY_BOQ_ITEM,
      itemCode: nextBoqItemCode(state.boqItems, state.companyProfile?.companyCode?.trim() || 'ARK'),
      scopeType: state.projectInfo.projectMode === 'Labor Only' ? 'Labor Only' : 'Supply & Install',
      laborSplits: undefined,
    });
    setDraftMats([]);
    setBoqModalOpen(true);
  };

  const openEditBoq = (item: BoqItem) => {
    setEditingBoq(item);
    setBoqForm({
      itemCode: item.itemCode,
      descriptionAr: item.descriptionAr,
      descriptionEn: item.descriptionEn,
      scopeType: item.scopeType,
      unit: item.unit,
      contractQty: item.contractQty,
      sellRateExclVat: item.sellRateExclVat,
      laborSubcontractorName: item.laborSubcontractorName,
      laborUnitRate: item.laborUnitRate,
      laborRateMode: item.laborRateMode,
      laborSplits: item.laborSplits ? item.laborSplits.map((sp) => ({ ...sp })) : undefined,
      primarySupplierName: item.primarySupplierName,
      pettyCashUnitAllowance: item.pettyCashUnitAllowance,
    });
    setDraftMats(
      state.materialRecipes
        .filter((m) => m.boqItemId === item.id)
        .map((m) => ({
          id: m.id,
          materialName: m.materialName,
          unit: m.unit,
          totalQty: String(round2(item.contractQty * m.qtyPerBoqUnit)),
          priceExcl: m.approvedUnitPriceExclVat,
          supplier: m.assignedSupplierName,
        }))
    );
    setBoqModalOpen(true);
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.intent === 'add_boq') {
      openAddBoq();
    } else if (initialAction.intent === 'add_material' && initialAction.boqItemId) {
      // The item form holds the whole breakdown: contractor (labor) and materials
      const target = state.boqItems.find((b) => b.id === initialAction.boqItemId);
      if (target) openEditBoq(target);
      else openAddMaterialDrawer(initialAction.boqItemId);
    } else if (initialAction.intent === 'assign_boq' && initialAction.boqItemId) {
      openAssignModal([initialAction.boqItemId]);
    } else if (initialAction.intent === 'edit_boq' && initialAction.boqItemId) {
      const target = state.boqItems.find((b) => b.id === initialAction.boqItemId);
      if (target) openEditBoq(target);
    } else if (initialAction.intent === 'inspect_boq' && initialAction.boqItemId) {
      const target = state.boqItems.find((b) => b.id === initialAction.boqItemId);
      if (target) {
        setExpandedIds((prev) => ({ ...prev, [target.id]: true }));
        setSearchQuery(target.itemCode);
      }
    }
    onConsumeAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction?.nonce]);

  // Contractor rate follows the ceiling while the item is still being priced
  const formHasProgress = !!editingBoq && state.progressMeasurements.some((p) => p.boqItemId === editingBoq.id);
  const formAutoRate = boqForm.laborRateMode === 'auto' && !(boqForm.laborSplits && boqForm.laborSplits.length > 0) && !formHasProgress;
  const formItemId = editingBoq?.id ?? '__new_item__';
  const formHasMaterials = boqForm.scopeType !== 'Labor Only' && state.projectInfo.projectMode !== 'Labor Only';
  const draftRecipes: MaterialRecipeItem[] = formHasMaterials
    ? draftMats
        .filter((d) => d.materialName.trim() && (Number(d.totalQty) || 0) > 0)
        .map((d) => ({
          id: d.id,
          boqItemId: formItemId,
          materialName: d.materialName.trim(),
          unit: d.unit.trim() || (lang === 'ar' ? 'وحدة' : 'Unit'),
          qtyPerBoqUnit:
            boqForm.contractQty > 0
              ? Number(((Number(d.totalQty) || 0) / boqForm.contractQty).toFixed(6))
              : Number(d.totalQty) || 0,
          approvedUnitPriceExclVat: d.priceExcl,
          assignedSupplierName: d.supplier,
        }))
    : [];
  const formState: ProjectState = {
    ...state,
    materialRecipes: [...state.materialRecipes.filter((m) => m.boqItemId !== formItemId), ...draftRecipes],
  };
  const formCeilingInfo = getLaborCeilingBreakdown(formState, {
    id: formItemId,
    scopeType: boqForm.scopeType,
    sellRateExclVat: boqForm.sellRateExclVat,
  });
  const formCeiling = formCeilingInfo.ceiling;
  const formLaborRate = formAutoRate ? formCeiling : boqForm.laborUnitRate;
  const formAwaitingMaterials = formAutoRate && formCeilingInfo.awaitingMaterials;
  const formOverCeiling =
    !formAutoRate &&
    !formCeilingInfo.awaitingMaterials &&
    !(boqForm.laborSplits && boqForm.laborSplits.length > 0) &&
    boqForm.sellRateExclVat > 0 &&
    formLaborRate > formCeiling + 0.005;

  const submitBoqForm = (e: React.FormEvent) => {
    e.preventDefault();
    const id = editingBoq ? editingBoq.id : `boq-${Date.now()}`;
    const cleanSplits = (boqForm.laborSplits ?? []).filter(
      (sp) => sp.subcontractorName.trim() !== ''
    );
    const nextItem: BoqItem = {
      id,
      ...boqForm,
      descriptionEn: boqForm.descriptionEn.trim() || boqForm.descriptionAr,
      laborSplits: cleanSplits.length > 0 ? cleanSplits : undefined,
      laborSubcontractorName:
        cleanSplits.length > 0 ? cleanSplits[0].subcontractorName.trim() : boqForm.laborSubcontractorName,
      laborUnitRate:
        cleanSplits.length > 0
          ? getEffectiveLaborUnitRate({
              id,
              ...boqForm,
              laborSplits: cleanSplits,
            })
          : formLaborRate,
      // Only a typed price (or a split) fixes the rate; picking a contractor keeps it automatic
      laborRateMode: formAutoRate && cleanSplits.length === 0 ? 'auto' : 'agreed',
    };
    const L2 = (ar: string, en: string) => (lang === 'ar' ? ar : en);
    const executed = state.progressMeasurements
      .filter((p) => p.boqItemId === id)
      .reduce((sum, p) => sum + p.newlyExecutedQty, 0);
    const blockers: string[] = [];
    if (state.boqItems.some((b) => b.id !== id && b.itemCode.trim() && b.itemCode.trim() === nextItem.itemCode.trim())) {
      blockers.push(L2(`رمز البند ${nextItem.itemCode} مستخدم لبند آخر.`, `Item code ${nextItem.itemCode} is already used.`));
    }
    if (editingBoq && nextItem.contractQty + 0.001 < executed) {
      blockers.push(
        L2(
          `المنفذ فعلياً ${round2(executed)} ${nextItem.unit} أكبر من كمية العقد الجديدة. عدّل قياسات الإنجاز أولاً.`,
          `Executed ${round2(executed)} ${nextItem.unit} exceeds the new contract qty. Adjust progress first.`
        )
      );
    }
    if (
      editingBoq &&
      nextItem.scopeType === 'Labor Only' &&
      editingBoq.scopeType !== 'Labor Only' &&
      state.supplyDeliveries.some((d) => d.boqItemId === id)
    ) {
      blockers.push(
        L2(
          'على البند توريدات مسجلة؛ لا يمكن تحويله إلى «مصنعية فقط» قبل حذف توريداته.',
          'The item has deliveries; remove them before switching it to Labor Only.'
        )
      );
    }
    const splitQty = cleanSplits.reduce((sum, sp) => sum + sp.allocatedQty, 0);
    if (cleanSplits.length > 0 && splitQty > nextItem.contractQty + 0.001) {
      blockers.push(
        L2(
          `مجموع كميات المقاولين (${round2(splitQty)}) أكبر من كمية العقد (${nextItem.contractQty}).`,
          `Split quantities (${round2(splitQty)}) exceed the contract qty (${nextItem.contractQty}).`
        )
      );
    }
    const incompleteMat = formHasMaterials
      ? draftMats.find((d) => Boolean(d.materialName.trim()) !== (Number(d.totalQty) || 0) > 0)
      : undefined;
    if (incompleteMat) {
      blockers.push(
        L2(
          `أكمل بيانات المادة ${incompleteMat.materialName.trim() || ''}: اسم المادة والكمية لكامل البند.`,
          'Complete the material line: its name and the quantity for the whole item.'
        )
      );
    }
    if (blockers.length > 0) {
      toast(blockers.join(' '), { type: 'error', durationMs: 7000 });
      return;
    }
    // The item's materials, as typed in the form
    const savedMats = state.materialRecipes.filter((m) => m.boqItemId === id);
    const keptIds = new Set(draftRecipes.map((m) => m.id));
    const removed = formHasMaterials ? savedMats.filter((m) => !keptIds.has(m.id)) : [];
    for (const m of removed) {
      if (isDeleteBlocked('material', m.id)) return;
    }
    onSaveBoqItem(nextItem);
    for (const m of removed) onDeleteMaterial(m.id);
    for (const m of draftRecipes) {
      const before = savedMats.find((x) => x.id === m.id);
      const changed =
        !before ||
        before.materialName !== m.materialName ||
        before.unit !== m.unit ||
        Math.abs(before.qtyPerBoqUnit - m.qtyPerBoqUnit) > 1e-9 ||
        Math.abs(before.approvedUnitPriceExclVat - m.approvedUnitPriceExclVat) > 1e-9;
      if (changed) onSaveMaterial({ ...m, boqItemId: id });
    }
    setBoqModalOpen(false);
    setExpandedIds((prev) => ({ ...prev, [id]: true }));
  };

  const openAddMaterialDrawer = (boqItemId: string) => {
    setMatQtyMode('total');
    setMatDrawerForm({
      materialName: '',
      unit: '',
      totalQty: 0,
      qtyPerBoqUnit: 0,
      approvedUnitPriceExclVat: 0,
      assignedSupplierName: '',
    });
    setMaterialDrawerState({ open: true, boqItemId, editingMatId: null });
  };

  const openEditMaterialDrawer = (mat: MaterialRecipeItem) => {
    const parent = state.boqItems.find((b) => b.id === mat.boqItemId);
    const totalReq = parent ? round2(parent.contractQty * mat.qtyPerBoqUnit) : mat.qtyPerBoqUnit;
    setMatQtyMode('total');
    setMatDrawerForm({
      materialName: mat.materialName,
      unit: mat.unit,
      totalQty: totalReq,
      qtyPerBoqUnit: mat.qtyPerBoqUnit,
      approvedUnitPriceExclVat: mat.approvedUnitPriceExclVat,
      assignedSupplierName: mat.assignedSupplierName ?? '',
    });
    setMaterialDrawerState({
      open: true,
      boqItemId: mat.boqItemId,
      editingMatId: mat.id,
    });
  };

  const submitMaterialDrawer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matDrawerForm.materialName.trim() || !materialDrawerState.boqItemId) return;
    const parent = state.boqItems.find((b) => b.id === materialDrawerState.boqItemId);
    const computedQtyPerBoqUnit =
      matQtyMode === 'total'
        ? parent && parent.contractQty > 0
          ? Number((Math.max(0, Number(matDrawerForm.totalQty) || 0) / parent.contractQty).toFixed(6))
          : Math.max(0, Number(matDrawerForm.totalQty) || 0)
        : Math.max(0, Number(matDrawerForm.qtyPerBoqUnit) || 0);

    onSaveMaterial({
      id: materialDrawerState.editingMatId ?? `mat-${Date.now()}`,
      boqItemId: materialDrawerState.boqItemId,
      materialName: matDrawerForm.materialName.trim(),
      unit: matDrawerForm.unit.trim() || (lang === 'ar' ? 'وحدة' : 'Unit'),
      qtyPerBoqUnit: computedQtyPerBoqUnit,
      approvedUnitPriceExclVat: Math.max(
        0,
        Number(matDrawerForm.approvedUnitPriceExclVat) || 0
      ),
      assignedSupplierName: matDrawerForm.assignedSupplierName.trim() || undefined,
    });
    setMaterialDrawerState({ open: false, boqItemId: '', editingMatId: null });
  };

  const totalSellExcl = round2(allMetrics.reduce((s, m) => s + m.totalSellExclVat, 0));
  const totalSellIncl = round2(allMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
  const totalCostExcl = round2(allMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
  const totalCostIncl = round2(allMetrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0));
  const totalProfitExcl = round2(totalSellExcl - totalCostExcl);

  const allFilteredSelected =
    filteredMetrics.length > 0 &&
    filteredMetrics.every((m) => selectedIds.includes(m.boqItem.id));

  // Focused, distraction-free Add / Edit BOQ Item View
  if (boqModalOpen) {
    const effectiveLaborRate =
      boqForm.laborSplits && boqForm.laborSplits.length > 0
        ? getEffectiveLaborUnitRate({ id: 'preview', ...boqForm })
        : formLaborRate;

    const preview = computeBoqItemImpactPreview(state, lang, {
      editingBoqId: editingBoq?.id ?? null,
      itemCode: boqForm.itemCode,
      scopeType: boqForm.scopeType,
      contractQty: boqForm.contractQty,
      sellRateExclVat: boqForm.sellRateExclVat,
      laborUnitRate: effectiveLaborRate,
      laborRateMode: formAutoRate ? 'auto' : 'agreed',
      pettyCashUnitAllowance: boqForm.pettyCashUnitAllowance,
      draftMaterials: formHasMaterials ? draftRecipes : undefined,
    });

    return (
      <FocusedEntryView
        lang={lang}
        title={editingBoq ? t(lang, 'editBoqItem') : t(lang, 'addBoqItem')}
        subtitle={
          editingBoq
            ? `${editingBoq.itemCode} · ${lang === 'ar' ? editingBoq.descriptionAr : editingBoq.descriptionEn}`
            : undefined
        }
        onBack={() => setBoqModalOpen(false)}
        preview={<ImpactPreviewCard preview={preview} lang={lang} />}
      >
        <form onSubmit={submitBoqForm} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'itemCode')}
              </label>
              <input
                type="text"
                required
                value={boqForm.itemCode}
                onChange={(e) => setBoqForm({ ...boqForm, itemCode: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'scopeType')}
              </label>
              <select
                value={state.projectInfo.projectMode === 'Labor Only' ? 'Labor Only' : boqForm.scopeType}
                disabled={state.projectInfo.projectMode === 'Labor Only'}
                onChange={(e) =>
                  setBoqForm({ ...boqForm, scopeType: e.target.value as ScopeType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600"
              >
                {state.projectInfo.projectMode !== 'Labor Only' && (
                  <option value="Supply & Install">{t(lang, 'modeSupplyInstall')}</option>
                )}
                <option value="Labor Only">{t(lang, 'modeLaborOnly')}</option>
              </select>
              {state.projectInfo.projectMode === 'Labor Only' && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'العقد مصنعية فقط — لا تُضاف مواد لهذا البند.'
                    : 'Labor Only contract — no materials allowed.'}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'unit')}
              </label>
              <input
                type="text"
                list="mizan-boq-units"
                required
                value={boqForm.unit}
                onChange={(e) => setBoqForm({ ...boqForm, unit: e.target.value })}
                placeholder={lang === 'ar' ? 'مثال: م²، م³، م.ط، عدد، مقطوعية' : 'e.g. m², m³, LM, No., LS'}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <datalist id="mizan-boq-units">
                {getBoqUnitOptions(lang).map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'descriptionAr')}
              </label>
              <input
                type="text"
                required
                value={boqForm.descriptionAr}
                onChange={(e) => setBoqForm({ ...boqForm, descriptionAr: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'descriptionEn')}
              </label>
              <input
                type="text"
                value={boqForm.descriptionEn}
                onChange={(e) => setBoqForm({ ...boqForm, descriptionEn: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'contractQty')}
              </label>
              <NumberInput
                step="0.01"
                min="0"
                required
                value={boqForm.contractQty}
                onChange={(e) =>
                  setBoqForm({ ...boqForm, contractQty: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'sellRateExclVat')}
              </label>
              <PriceInput
                required
                vatRate={vatRate}
                valueExcl={boqForm.sellRateExclVat}
                onChangeExcl={(v) => setBoqForm({ ...boqForm, sellRateExclVat: v })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          </div>

          {budgetReady ? (
            <>
          <div className="pt-2 border-t border-slate-200">
            <h3 className="t-section">{lang === 'ar' ? 'تحليل سعر البند' : 'Rate analysis'}</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">{lang === 'ar' ? 'الأسعار شاملة الضريبة' : 'Prices include VAT'}</p>
          </div>
          <div className="t-sub">{lang === 'ar' ? 'المصنعية' : 'Labor'}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t(lang, 'subcontractor')}
              </label>
              <PartnerPicker
                state={state}
                lang={lang}
                role="subcontractor"
                value={boqForm.laborSubcontractorName}
                onChange={(val) =>
                  setBoqForm({ ...boqForm, laborSubcontractorName: val })
                }
                onSavePartner={onSavePartner}
              />
            </div>
            <div>
              <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600 mb-1">
                <span>{t(lang, 'laborUnitRate')}</span>
                {formAwaitingMaterials ? (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded">
                    {lang === 'ar' ? 'سعر مبدئي' : 'Provisional — materials not priced'}
                  </span>
                ) : formAutoRate ? (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded">
                    {lang === 'ar' ? 'تلقائي' : 'Auto'}
                  </span>
                ) : (
                  !formHasProgress &&
                  !(boqForm.laborSplits && boqForm.laborSplits.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setBoqForm({ ...boqForm, laborRateMode: 'auto' })}
                      className="text-[11px] font-semibold text-teal-700 hover:text-teal-900"
                    >
                      {lang === 'ar' ? 'تلقائي' : 'Auto'}
                    </button>
                  )
                )}
              </label>
              <PriceInput
                required
                vatRate={vatRate}
                valueExcl={formLaborRate}
                onChangeExcl={(v) => setBoqForm({ ...boqForm, laborUnitRate: v, laborRateMode: 'agreed' })}
                className={`w-full px-3 py-2 text-sm border rounded-lg font-mono-num ${
                  formAwaitingMaterials
                    ? 'border-amber-300 bg-amber-50/40'
                    : formAutoRate
                    ? 'border-teal-300 bg-teal-50/40'
                    : formOverCeiling
                    ? 'border-amber-400'
                    : 'border-slate-300'
                }`}
              />
              <div className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                <div className="font-mono-num">
                  {lang === 'ar' ? `سقف سعر المقاول: ${P(formCeiling)}` : `Contractor rate ceiling: ${P(formCeiling)}`}
                </div>
                {formOverCeiling && (
                  <div className="font-medium text-amber-700">
                    {lang === 'ar'
                      ? `أعلى من السقف بـ ${P(formLaborRate - formCeiling)} للوحدة`
                      : `${P(formLaborRate - formCeiling)} per unit above the ceiling`}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Multi-Contractor Split Section */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="t-sub">
                {t(lang, 'splitLaborTitle')}
              </span>
              <button
                type="button"
                onClick={() => {
                  const current = boqForm.laborSplits ?? [];
                  const allocSoFar = current.reduce((s, sp) => s + sp.allocatedQty, 0);
                  const nextRow: LaborSplit = {
                    id: `split-${Date.now()}-${current.length + 1}`,
                    subcontractorName:
                      current.length === 0 ? boqForm.laborSubcontractorName : '',
                    allocatedQty:
                      current.length === 0
                        ? boqForm.contractQty
                        : Math.max(0, round2(boqForm.contractQty - allocSoFar)),
                    laborUnitRate: boqForm.laborUnitRate,
                  };
                  setBoqForm({ ...boqForm, laborSplits: [...current, nextRow] });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-700 bg-white border border-teal-200 hover:bg-teal-50 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t(lang, 'addSplitRow')}</span>
              </button>
            </div>

            {boqForm.laborSplits && boqForm.laborSplits.length > 0 && (
              <div className="space-y-2">
                {boqForm.laborSplits.map((sp, idx) => (
                  <div
                    key={sp.id}
                    className="grid grid-cols-12 gap-2 items-end bg-white p-2 rounded-md border border-slate-200"
                  >
                    <div className="col-span-6">
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'subcontractor')}
                      </label>
                      <PartnerPicker
                        state={state}
                        lang={lang}
                        role="subcontractor"
                        value={sp.subcontractorName}
                        onChange={(val) =>
                          setBoqForm((prev) => ({
                            ...prev,
                            laborSplits: (prev.laborSplits ?? []).map((row, i) =>
                              i === idx ? { ...row, subcontractorName: val } : row
                            ),
                          }))
                        }
                        onSavePartner={onSavePartner}
                        compact
                      />
                    </div>
                    <div className="col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'allocatedQtyLabel')}
                      </label>
                      <NumberInput
                        step="0.01"
                        min="0"
                        value={sp.allocatedQty}
                        onChange={(e) =>
                          setBoqForm((prev) => ({
                            ...prev,
                            laborSplits: (prev.laborSplits ?? []).map((row, i) =>
                              i === idx
                                ? { ...row, allocatedQty: Number(e.target.value) || 0 }
                                : row
                            ),
                          }))
                        }
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded font-mono-num"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'laborUnitRate')}
                      </label>
                      <PriceInput
                        vatRate={vatRate}
                        valueExcl={sp.laborUnitRate}
                        onChangeExcl={(v) =>
                          setBoqForm((prev) => ({
                            ...prev,
                            laborSplits: (prev.laborSplits ?? []).map((row, i) =>
                              i === idx ? { ...row, laborUnitRate: v } : row
                            ),
                          }))
                        }
                        className="w-full px-2 py-1 text-xs border border-slate-300 rounded font-mono-num"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setBoqForm((prev) => {
                            const remaining = (prev.laborSplits ?? []).filter(
                              (_, i) => i !== idx
                            );
                            return {
                              ...prev,
                              laborSplits: remaining.length > 0 ? remaining : undefined,
                            };
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-700"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="text-[11px] font-mono-num text-slate-600 flex flex-wrap justify-between gap-2">
                  <span>
                    {t(lang, 'splitTotalAllocated')}:{' '}
                    <strong>
                      {formatNumber(
                        boqForm.laborSplits.reduce((s, sp) => s + sp.allocatedQty, 0)
                      )}{' '}
                      / {formatNumber(boqForm.contractQty)} {boqForm.unit}
                    </strong>
                  </span>
                  <span>
                    {t(lang, 'splitWeightedRate')}:{' '}
                    <strong>
                      {M(getEffectiveLaborUnitRate({ id: 'preview', ...boqForm }))}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>


          {formHasMaterials && (() => {
            const L3 = (ar: string, en: string) => (lang === 'ar' ? ar : en);
            const unitMaterials = draftRecipes.reduce((sum, m) => sum + m.qtyPerBoqUnit * m.approvedUnitPriceExclVat, 0);
            const unitLabor = boqForm.laborSplits && boqForm.laborSplits.length > 0 ? effectiveLaborRate : formLaborRate;
            const unitTotal = unitMaterials + unitLabor;
            const pct = boqForm.sellRateExclVat > 0 ? (unitTotal / boqForm.sellRateExclVat) * 100 : 0;
            const knownNames = Array.from(new Set(state.materialRecipes.map((m) => m.materialName.trim()).filter(Boolean)));
            const patchMat = (i: number, p: Partial<DraftMat>) =>
              setDraftMats((prev) => prev.map((d, k) => (k === i ? { ...d, ...p } : d)));
            return (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="t-sub">{L3('المواد', 'Materials')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftMats((prev) => [
                        ...prev,
                        { id: `mat-${Date.now()}-${prev.length + 1}`, materialName: '', unit: '', totalQty: '', priceExcl: 0 },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-700 bg-white border border-teal-200 hover:bg-teal-50 rounded-md"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{L3('إضافة مادة', 'Add material')}</span>
                  </button>
                </div>
                <div className="max-w-md">
                  <label className="block text-[11px] text-slate-500 mb-0.5">{t(lang, 'primarySupplier')}</label>
                  <PartnerPicker
                    state={state}
                    lang={lang}
                    role="supplier"
                    value={boqForm.primarySupplierName}
                    onChange={(val) => setBoqForm({ ...boqForm, primarySupplierName: val })}
                    onSavePartner={onSavePartner}
                  />
                </div>
                <datalist id="mizan-known-materials">
                  {knownNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <datalist id="mizan-form-mat-units">
                  {getMaterialUnitOptions(lang).map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
                {draftMats.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {L3(
                      'أضف مواد البند: الاسم والوحدة والكمية وسعر الوحدة.',
                      'Add the item materials: name, unit, quantity and unit price.'
                    )}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {draftMats.map((d, i) => {
                      const qty = Number(d.totalQty) || 0;
                      const lineIncl = lineAmounts(qty, d.priceExcl, vatRate).incl;
                      return (
                        <div key={d.id} className="grid grid-cols-12 gap-2 items-end bg-white p-2 rounded-md border border-slate-200">
                          <div className="col-span-12 sm:col-span-4">
                            <label className="block text-[11px] text-slate-500 mb-0.5">{L3('المادة', 'Material')}</label>
                            <input
                              type="text"
                              list="mizan-known-materials"
                              value={d.materialName}
                              onChange={(e) => patchMat(i, { materialName: e.target.value })}
                              placeholder={L3('مثال: أسمنت', 'e.g. Cement')}
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-0.5">{L3('الوحدة', 'Unit')}</label>
                            <input
                              type="text"
                              list="mizan-form-mat-units"
                              value={d.unit}
                              onChange={(e) => patchMat(i, { unit: e.target.value })}
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-0.5">{L3('الكمية', 'Qty for the item')}</label>
                            <NumberInput
                              value={d.totalQty}
                              onChange={(e) => patchMat(i, { totalQty: e.target.value })}
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded font-mono-num"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-0.5">{L3('سعر الوحدة', 'Unit price incl. VAT')}</label>
                            <PriceInput
                              vatRate={vatRate}
                              valueExcl={d.priceExcl}
                              onChangeExcl={(v) => patchMat(i, { priceExcl: v })}
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded font-mono-num"
                            />
                          </div>
                          <div className="col-span-10 sm:col-span-1 text-[11px] font-mono-num text-slate-700 pb-1.5 whitespace-nowrap">
                            {lineIncl > 0 ? formatNumber(lineIncl) : ''}
                          </div>
                          <div className="col-span-2 sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setDraftMats((prev) => prev.filter((_, k) => k !== i))}
                              className="p-1 text-slate-400 hover:text-red-700"
                              aria-label={t(lang, 'delete')}
                              title={t(lang, 'delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {boqForm.sellRateExclVat > 0 && (unitMaterials > 0 || unitLabor > 0) && (
                  <div className="text-[11px] font-mono-num text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      {L3('تكلفة الوحدة', 'Unit cost incl. VAT')}:{' '}
                      {L3('مواد', 'materials')} {M(unitMaterials)} + {L3('مصنعية', 'labor')} {M(unitLabor)} ={' '}
                      <strong className="text-slate-900">{M(unitTotal)}</strong>
                    </span>
                    <span>
                      {L3('من سعر الوحدة', 'of the owner rate')} {P(boqForm.sellRateExclVat)} ({pct.toFixed(0)}%)
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
            </>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs bg-slate-50 border border-slate-200 rounded-lg">
              <span className="text-slate-700 leading-relaxed">
                {lang === 'ar'
                  ? 'تفصيص البند إلى مصنعية ومواد وإسناد المقاول والمورد يكون بعد اعتماد ميزانية المشروع.'
                  : 'Breaking the item into labor and materials, and assigning contractors and suppliers, comes after the project budget is approved.'}
              </span>
              {onOpenBudgetPolicy && (
                <button
                  type="button"
                  onClick={onOpenBudgetPolicy}
                  className="shrink-0 px-3 py-1.5 font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                >
                  {lang === 'ar' ? 'ضبط ميزانية المشروع' : 'Set the budget'}
                </button>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setBoqModalOpen(false)}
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

  // Focused, distraction-free Add / Edit Material Component View
  if (materialDrawerState.open) {
    const parentBoq = state.boqItems.find(
      (b) => b.id === materialDrawerState.boqItemId
    );
    const contractQty = parentBoq?.contractQty ?? 0;
    const effectiveTotalQty =
      matQtyMode === 'total'
        ? round2(Math.max(0, Number(matDrawerForm.totalQty) || 0))
        : round2(contractQty * Math.max(0, Number(matDrawerForm.qtyPerBoqUnit) || 0));
    const effectiveQtyPerBoqUnit =
      matQtyMode === 'total'
        ? contractQty > 0
          ? Number((effectiveTotalQty / contractQty).toFixed(6))
          : effectiveTotalQty
        : Math.max(0, Number(matDrawerForm.qtyPerBoqUnit) || 0);
    const totalMaterialCostIncl = lineAmounts(
      effectiveTotalQty,
      Math.max(0, Number(matDrawerForm.approvedUnitPriceExclVat) || 0),
      vatRate
    ).incl;

    const preview = computeMaterialRecipeImpactPreview(state, lang, {
      boqItemId: materialDrawerState.boqItemId,
      editingMatId: materialDrawerState.editingMatId,
      materialName: matDrawerForm.materialName,
      unit: matDrawerForm.unit,
      qtyPerBoqUnit: effectiveQtyPerBoqUnit,
      totalQty: effectiveTotalQty,
      approvedUnitPriceExclVat: matDrawerForm.approvedUnitPriceExclVat,
    });

    return (
      <FocusedEntryView
        lang={lang}
        title={
          materialDrawerState.editingMatId
            ? t(lang, 'editMaterialTitle')
            : t(lang, 'addMaterialTitle')
        }
        subtitle={
          parentBoq
            ? `${parentBoq.itemCode} · ${lang === 'ar' ? parentBoq.descriptionAr : parentBoq.descriptionEn}`
            : undefined
        }
        onBack={() =>
          setMaterialDrawerState({ open: false, boqItemId: '', editingMatId: null })
        }
        preview={<ImpactPreviewCard preview={preview} lang={lang} />}
      >
        <form onSubmit={submitMaterialDrawer} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              {t(lang, 'materialName')} <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={matDrawerForm.materialName}
              onChange={(e) =>
                setMatDrawerForm({ ...matDrawerForm, materialName: e.target.value })
              }
              placeholder={lang === 'ar' ? 'مثال: أسمنت بورتلاندي، حديد تسليح، بلك، دهان...' : 'e.g. Portland Cement, Rebar, Block, Paint...'}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              {t(lang, 'assignedSupplierCol')}
            </label>
            <PartnerPicker
              state={state}
              lang={lang}
              role="supplier"
              value={matDrawerForm.assignedSupplierName}
              onChange={(val) =>
                setMatDrawerForm({ ...matDrawerForm, assignedSupplierName: val })
              }
              onSavePartner={onSavePartner}
              placeholder={
                parentBoq?.primarySupplierName || t(lang, 'defaultPrimaryFallback')
              }
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">
                {lang === 'ar' ? 'طريقة إدخال الكمية' : 'Quantity Entry Basis'}
              </span>
              <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    if (matQtyMode === 'total') return;
                    setMatDrawerForm((prev) => ({
                      ...prev,
                      totalQty: round2(contractQty * (Number(prev.qtyPerBoqUnit) || 0)),
                    }));
                    setMatQtyMode('total');
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                    matQtyMode === 'total'
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'ar' ? 'إجمالي الكمية للبند' : 'Total Qty for Item'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (matQtyMode === 'per_unit') return;
                    setMatDrawerForm((prev) => ({
                      ...prev,
                      qtyPerBoqUnit:
                        contractQty > 0
                          ? Number(((Number(prev.totalQty) || 0) / contractQty).toFixed(4))
                          : prev.totalQty,
                    }));
                    setMatQtyMode('per_unit');
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                    matQtyMode === 'per_unit'
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'ar'
                    ? `لكل 1 ${parentBoq?.unit || 'وحدة بند'}`
                    : `Per 1 ${parentBoq?.unit || 'BOQ unit'}`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {t(lang, 'unit')} <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  list="mizan-mat-units"
                  required
                  value={matDrawerForm.unit}
                  onChange={(e) =>
                    setMatDrawerForm({ ...matDrawerForm, unit: e.target.value })
                  }
                  placeholder={lang === 'ar' ? 'كيس، حبة، طن، م³، كجم...' : 'Bag, Piece, Ton, m³...'}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
                <datalist id="mizan-mat-units">
                  {getMaterialUnitOptions(lang).map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {matQtyMode === 'total'
                    ? lang === 'ar'
                      ? 'الكمية الإجمالية'
                      : 'Total Quantity'
                    : t(lang, 'qtyPerBoqUnit')}
                </label>
                {matQtyMode === 'total' ? (
                  <NumberInput
                    step="any"
                    min="0"
                    required
                    value={matDrawerForm.totalQty || ''}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setMatDrawerForm({
                        ...matDrawerForm,
                        totalQty: val,
                        qtyPerBoqUnit:
                          contractQty > 0 ? Number((val / contractQty).toFixed(6)) : val,
                      });
                    }}
                    onWheel={(e) => (e.target as HTMLInputElement).blur()}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                  />
                ) : (
                  <NumberInput
                    step="any"
                    min="0"
                    required
                    value={matDrawerForm.qtyPerBoqUnit || ''}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setMatDrawerForm({
                        ...matDrawerForm,
                        qtyPerBoqUnit: val,
                        totalQty: round2(contractQty * val),
                      });
                    }}
                    onWheel={(e) => (e.target as HTMLInputElement).blur()}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  {t(lang, 'approvedUnitPrice')}
                </label>
                <PriceInput
                  required
                  vatRate={vatRate}
                  valueExcl={Math.max(0, Number(matDrawerForm.approvedUnitPriceExclVat) || 0)}
                  onChangeExcl={(v) => setMatDrawerForm({ ...matDrawerForm, approvedUnitPriceExclVat: v })}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              {lang === 'ar' ? 'إجمالي المادة' : 'Total material cost incl. VAT'}:{' '}
              <strong className="font-mono-num text-slate-900">
                {formatCurrency(totalMaterialCostIncl, currency)}
              </strong>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setMaterialDrawerState({ open: false, boqItemId: '', editingMatId: null })
                }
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
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  // Focused, distraction-free Quick Labor & Materials Assignment View
  if (assignModalOpen) {
    const assignPreview = computeBulkAssignImpactPreview(state, lang, {
      boqItemIds: assignTargetIds,
      laborUnitRate:
        !assignUseSplits && assignLaborRate.trim() !== ''
          ? Math.max(0, Number(assignLaborRate) || 0)
          : undefined,
      laborSplits:
        assignTargetIds.length === 1 && assignUseSplits ? assignSplits : undefined,
      clearSplits: assignTargetIds.length === 1 && !assignUseSplits,
    });

    return (
      <FocusedEntryView
        lang={lang}
        title={t(lang, 'assignModalTitle')}
        subtitle={assignTargetIds
          .map((id) => state.boqItems.find((b) => b.id === id)?.itemCode)
          .filter(Boolean)
          .join(' · ')}
        onBack={() => setAssignModalOpen(false)}
        preview={<ImpactPreviewCard preview={assignPreview} lang={lang} />}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-5">
          {assignError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800">
              {assignError}
            </div>
          )}

          {/* Subcontractor Labor Assignment */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="t-sub">
                {t(lang, 'assignLaborSection')}
              </div>
              {assignTargetIds.length === 1 && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assignUseSplits}
                    onChange={(e) => setAssignUseSplits(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span>{t(lang, 'splitLaborTitle')}</span>
                </label>
              )}
            </div>

            {!assignUseSplits || assignTargetIds.length > 1 ? (
              <>
                <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAssignSubMode('new')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      assignSubMode === 'new'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    + {t(lang, 'addNewPartnerContractor')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignSubMode('existing')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      assignSubMode === 'existing'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t(lang, 'selectExistingPartner')} ({knownContractors.length})
                  </button>
                </div>

                {assignSubMode === 'new' ? (
                  <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600">
                        {t(lang, 'entityTypeLabel')}
                      </span>
                      <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
                        <button
                          type="button"
                          onClick={() => setNewSubEntityType('individual')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                            newSubEntityType === 'individual'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <User className="w-3 h-3" />
                          <span>{t(lang, 'entityIndividual')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewSubEntityType('company')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                            newSubEntityType === 'company'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          <Building2 className="w-3 h-3" />
                          <span>{t(lang, 'entityCompany')}</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                        {newSubEntityType === 'individual'
                          ? t(lang, 'partnerNameRequired')
                          : t(lang, 'companyNameRequired')}
                      </label>
                      <input
                        type="text"
                        value={newSubName}
                        onChange={(e) => setNewSubName(e.target.value)}
                        placeholder={t(lang, 'keepUnchanged')}
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    {newSubEntityType === 'individual' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            {t(lang, 'nationalIdOptional')}
                          </label>
                          <input
                            type="text"
                            value={newSubNationalId}
                            onChange={(e) => setNewSubNationalId(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            {t(lang, 'mobileOptional')}
                          </label>
                          <input
                            type="text"
                            value={newSubMobile}
                            onChange={(e) => setNewSubMobile(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            {t(lang, 'crNumberOptional')}
                          </label>
                          <input
                            type="text"
                            value={newSubCrNumber}
                            onChange={(e) => setNewSubCrNumber(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            {t(lang, 'contactPersonNameOptional')}
                          </label>
                          <input
                            type="text"
                            value={newSubContactName}
                            onChange={(e) => setNewSubContactName(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">
                            {t(lang, 'contactPersonPhoneOptional')}
                          </label>
                          <input
                            type="text"
                            value={newSubContactPhone}
                            onChange={(e) => setNewSubContactPhone(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      {t(lang, 'subcontractor')}
                    </label>
                    <select
                      value={assignSubcontractor}
                      onChange={(e) => setAssignSubcontractor(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">{t(lang, 'keepUnchanged')}</option>
                      {knownContractors.map((c) => {
                        const prof = findPartnerProfile(state, 'subcontractor', c);
                        const suffix = prof
                          ? ` (${
                              prof.entityType === 'individual'
                                ? t(lang, 'entityIndividual')
                                : lang === 'ar'
                                ? 'منشأة'
                                : 'Company'
                            })`
                          : '';
                        return (
                          <option key={c} value={c}>
                            {c}
                            {suffix}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    {t(lang, 'updateLaborRateOptional')}
                  </label>
                  <NumberInput
                    step="0.01"
                    min="0"
                    value={assignLaborRate}
                    onChange={(e) => setAssignLaborRate(e.target.value)}
                    placeholder={t(lang, 'keepUnchanged')}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num"
                  />
                  {(() => {
                    const autoItems = assignTargetIds
                      .map((id) => state.boqItems.find((b) => b.id === id))
                      .filter((b): b is BoqItem => !!b && isLaborRateAuto(state, b));
                    if (autoItems.length === 0 || assignLaborRate.trim() !== '') return null;
                    const waiting = autoItems.some((b) => isLaborRateAwaitingMaterials(state, b));
                    return (
                      <div className={`mt-1 text-[11px] ${waiting ? 'text-amber-700 font-medium' : 'text-slate-500'}`}>
                        {lang === 'ar'
                          ? waiting
                            ? 'اتركه فارغاً للتسعير التلقائي.'
                            : 'اتركه فارغاً للتسعير التلقائي.'
                          : waiting
                          ? 'Leave blank for automatic pricing.'
                          : 'Leave blank for automatic pricing.'}
                      </div>
                    );
                  })()}
                </div>
              </>
            ) : (
              (() => {
                const targetItem = state.boqItems.find((b) => b.id === assignTargetIds[0]);
                const totalAlloc = round2(
                  assignSplits.reduce((s, sp) => s + (Number(sp.allocatedQty) || 0), 0)
                );
                const totalCost = assignSplits.reduce(
                  (s, sp) =>
                    s + (Number(sp.allocatedQty) || 0) * (Number(sp.laborUnitRate) || 0),
                  0
                );
                const weightedRate =
                  targetItem && targetItem.contractQty > 0
                    ? totalCost / targetItem.contractQty
                    : totalAlloc > 0
                    ? totalCost / totalAlloc
                    : 0;

                return (
                  <div className="space-y-2.5">
                    {assignSplits.map((sp, idx) => (
                      <div
                        key={sp.id}
                        className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-2"
                      >
                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-6">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {t(lang, 'subcontractor')}
                            </label>
                            <PartnerPicker
                              state={state}
                              lang={lang}
                              role="subcontractor"
                              value={sp.subcontractorName}
                              onChange={(val) =>
                                setAssignSplits((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, subcontractorName: val } : row
                                  )
                                )
                              }
                              onSavePartner={onSavePartner}
                              required
                              compact
                            />
                          </div>
                          <div className="col-span-3">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {t(lang, 'allocatedQtyLabel')} ({targetItem?.unit})
                            </label>
                            <NumberInput
                              step="0.01"
                              min="0"
                              required
                              value={sp.allocatedQty}
                              onChange={(e) =>
                                setAssignSplits((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, allocatedQty: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md font-mono-num"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {t(lang, 'laborUnitRate')}
                            </label>
                            <PriceInput
                              required
                              vatRate={vatRate}
                              valueExcl={Number(sp.laborUnitRate) || 0}
                              onChangeExcl={(v) =>
                                setAssignSplits((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, laborUnitRate: v } : row))
                                )
                              }
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md font-mono-num"
                            />
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                setAssignSplits((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-slate-400 hover:text-red-700 rounded"
                              aria-label={t(lang, 'delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setAssignSplits((prev) => [
                            ...prev,
                            {
                              id: `split-${Date.now()}`,
                              subcontractorName: '',
                              allocatedQty: Math.max(
                                0,
                                round2((targetItem?.contractQty ?? 0) - totalAlloc)
                              ),
                              laborUnitRate: targetItem?.laborUnitRate ?? 0,
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-700 bg-white border border-teal-200 hover:bg-teal-50 rounded-md"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t(lang, 'addSplitRow')}</span>
                      </button>

                      <div className="text-[11px] font-mono-num text-slate-600">
                        <span>
                          {t(lang, 'splitTotalAllocated')}:{' '}
                          <strong
                            className={
                              targetItem && Math.abs(totalAlloc - targetItem.contractQty) > 0.01
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {formatNumber(totalAlloc)} / {formatNumber(targetItem?.contractQty ?? 0)}{' '}
                            {targetItem?.unit}
                          </strong>
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {t(lang, 'splitWeightedRate')}:{' '}
                          <strong className="text-slate-900">
                            {M(weightedRate)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>

          {/* Supplier Material Assignment */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
            <div className="t-sub">
              {t(lang, 'assignMaterialsSection')}
            </div>

            <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-lg">
              <button
                type="button"
                onClick={() => setAssignSupMode('new')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  assignSupMode === 'new'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + {t(lang, 'addNewPartnerSupplier')}
              </button>
              <button
                type="button"
                onClick={() => setAssignSupMode('existing')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  assignSupMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(lang, 'selectExistingPartner')} ({knownSuppliers.length})
              </button>
            </div>

            {assignSupMode === 'new' ? (
              <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {t(lang, 'entityTypeLabel')}
                  </span>
                  <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
                    <button
                      type="button"
                      onClick={() => setNewSupEntityType('individual')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                        newSupEntityType === 'individual'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      <User className="w-3 h-3" />
                      <span>{t(lang, 'entityIndividual')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewSupEntityType('company')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                        newSupEntityType === 'company'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      <Building2 className="w-3 h-3" />
                      <span>{t(lang, 'entityCompany')}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    {newSupEntityType === 'individual'
                      ? t(lang, 'partnerNameRequired')
                      : t(lang, 'companyNameRequired')}
                  </label>
                  <input
                    type="text"
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder={t(lang, 'keepUnchanged')}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {newSupEntityType === 'individual' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'nationalIdOptional')}
                      </label>
                      <input
                        type="text"
                        value={newSupNationalId}
                        onChange={(e) => setNewSupNationalId(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'mobileOptional')}
                      </label>
                      <input
                        type="text"
                        value={newSupMobile}
                        onChange={(e) => setNewSupMobile(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'crNumberOptional')}
                      </label>
                      <input
                        type="text"
                        value={newSupCrNumber}
                        onChange={(e) => setNewSupCrNumber(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'contactPersonNameOptional')}
                      </label>
                      <input
                        type="text"
                        value={newSupContactName}
                        onChange={(e) => setNewSupContactName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        {t(lang, 'contactPersonPhoneOptional')}
                      </label>
                      <input
                        type="text"
                        value={newSupContactPhone}
                        onChange={(e) => setNewSupContactPhone(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {t(lang, 'supplier')}
                </label>
                <select
                  value={assignSupplier}
                  onChange={(e) => setAssignSupplier(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">{t(lang, 'keepUnchanged')}</option>
                  {knownSuppliers.map((s) => {
                    const prof = findPartnerProfile(state, 'supplier', s);
                    const suffix = prof
                      ? ` (${
                          prof.entityType === 'individual'
                            ? t(lang, 'entityIndividual')
                            : lang === 'ar'
                            ? 'منشأة'
                            : 'Company'
                        })`
                      : '';
                    return (
                      <option key={s} value={s}>
                        {s}
                        {suffix}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={assignToMaterials}
                onChange={(e) => setAssignToMaterials(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>{t(lang, 'applySupplierToMaterials')}</span>
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {t(lang, 'applyAssignmentBtn')}
            </button>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'boqTitle')}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-800">
              {state.projectInfo.quotationRef}
            </span>
            <span aria-hidden="true">·</span>
            <span>{state.projectInfo.clientName}</span>
            <span aria-hidden="true">·</span>
            <span>{state.projectInfo.siteSupervisor}</span>
          </>
        }
        actions={
          <>
            <HeaderAction
              icon={UserCheck}
              onClick={() => gate('assign_partners', () => openAssignModal(selectedIds))}
              label={
                selectedIds.length > 0
                  ? `${t(lang, 'assignSelectedBtn')} (${selectedIds.length})`
                  : t(lang, 'assignQuickBtn')
              }
            />
            {onSaveVariationOrder && (
              <HeaderAction
                icon={FileDiff}
                onClick={() => gate('variation_order', () => setVoDrawerOpen(true))}
                label={
                  (state.variationOrders?.length ?? 0) > 0
                    ? `${lang === 'ar' ? 'أوامر التغيير' : 'Variation Orders'} (${state.variationOrders!.length})`
                    : lang === 'ar'
                    ? 'أوامر التغيير'
                    : 'Variation Orders'
                }
              />
            )}
          </>
        }
        primary={<HeaderAction icon={Plus} tone="primary" onClick={openAddBoq} label={t(lang, 'addBoqItem')} />}
        reports={
          onCreateModuleReport && (() => {
            const elig = computeReportEligibility(state);
            return (
              <ModuleReportsMenu
                lang={lang}
                items={[
                  {
                    id: 'boq-prof',
                    kind: 'report',
                    label: lang === 'ar' ? 'تقرير جدول الكميات والهوامش' : 'BOQ & Profitability Report',
                    disabled: !elig.moduleReports.boq_profitability.available,
                    onSelect: () => onCreateModuleReport('boq_profitability', 'boq'),
                  },
                  {
                    id: 'mat-plan',
                    kind: 'report',
                    label: lang === 'ar' ? 'جدول احتياجات المواد' : 'Materials Requirement Plan',
                    disabled: !elig.moduleReports.materials_plan.available,
                    onSelect: () => onCreateModuleReport('materials_plan', 'boq'),
                  },
                ]}
              />
            );
          })()
        }
      />

      {/* Unified BOQ Financial Strip */}
      {(() => {
        // The plan is judged against the materials + labor budget, not the net profit target.
        const directBudgetPct = getDirectCostPct(state);
        const marginPct = totalSellExcl > 0 ? round2((totalProfitExcl / totalSellExcl) * 100) : 0;
        const costPct = totalSellExcl > 0 ? round2((totalCostExcl / totalSellExcl) * 100) : 0;
        const costTone: 'default' | 'red' = totalSellExcl > 0 && costPct > directBudgetPct + 0.005 ? 'red' : 'default';
        const marginTone: 'emerald' | 'red' = totalProfitExcl < 0 || costTone === 'red' ? 'red' : 'emerald';
        return (
          <LedgerStatStrip
            items={[
              {
                label: t(lang, 'contractRevenue'),
                value: formatCurrency(totalSellIncl, currency),
                subValue: `${allMetrics.length} ${lang === 'ar' ? 'بند' : 'BOQ items'}`,
              },
              {
                label: lang === 'ar' ? 'قبل الضريبة' : 'Before VAT',
                value: formatCurrency(totalSellExcl, currency),
                subValue: `${lang === 'ar' ? 'الضريبة' : 'VAT'} ${formatCurrency(round2(totalSellIncl - totalSellExcl), currency)}`,
              },
              {
                label: t(lang, 'estimatedDirectCost'),
                value: formatCurrency(totalCostIncl, currency),
                tone: costTone,
                // Before-VAT cost shown so contract (before VAT) − cost = margin adds up on screen
                subValue:
                  totalSellExcl > 0
                    ? lang === 'ar'
                      ? `قبل الضريبة ${formatNumber(totalCostExcl)} · ${costPct}% من ${directBudgetPct}%`
                      : `Before VAT ${formatNumber(totalCostExcl)} · ${costPct}% of ${directBudgetPct}% budget`
                    : undefined,
              },
              {
                label: t(lang, 'expectedProfit'),
                value: formatCurrency(totalProfitExcl, currency),
                tone: marginTone,
                subValue: `${marginPct}% · ${lang === 'ar' ? 'قبل الضريبة' : 'before VAT'}`,
              },
            ]}
          />
        );
      })()}

      {/* BOQ Section Table-First */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          {/* Clean Search Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchBoq')}
                className="w-full ps-9 pe-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <span className="text-xs text-slate-500">
              {lang === 'ar' ? 'الأسعار شاملة الضريبة' : 'Prices include VAT'}
            </span>
          </div>

          {selectedIds.length > 0 && (
            <div className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-lg flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-teal-900">
                {selectedIds.length} {t(lang, 'selectedCountLabel')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => gate('assign_partners', () => openAssignModal(selectedIds))}
                  className="px-3 py-1 bg-teal-700 text-white font-semibold rounded-md hover:bg-teal-800"
                >
                  {t(lang, 'assignSelectedBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1 text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  {t(lang, 'cancel')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* BOQ Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-3 text-center w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all"
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </th>
                <th className="py-3 px-3 text-start whitespace-nowrap">{t(lang, 'materialsCountLabel')}</th>
                <th className="py-3 px-3 text-start whitespace-nowrap">{t(lang, 'itemCode')}</th>
                <th className="py-3 px-3 text-start">{t(lang, 'description')}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap">{t(lang, 'contractQty')}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap">{lang === 'ar' ? 'سعر الوحدة' : 'Owner rate'}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap">{lang === 'ar' ? 'تكلفة الوحدة' : 'Direct unit cost'}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap">{t(lang, 'expectedProfit')}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap sticky end-0 bg-slate-50">{t(lang, 'actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredMetrics.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                    {t(lang, 'noData')}
                  </td>
                </tr>
              ) : (
                filteredMetrics.map((m) => {
                  const item = m.boqItem;
                  const isExpanded = !!expandedIds[item.id];
                  const isChecked = selectedIds.includes(item.id);
                  const isLaborOnly =
                    state.projectInfo.projectMode === 'Labor Only' || item.scopeType === 'Labor Only';

                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        className={`transition-colors ${
                          isChecked ? 'bg-teal-50/40' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectRow(item.id)}
                            aria-label={`Select ${item.itemCode}`}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <button
                            onClick={() => toggleExpand(item.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                              isExpanded
                                ? 'bg-teal-50 text-teal-800 border-teal-200'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            <span className="font-mono-num">
                              {isLaborOnly ? '0' : m.materials.length}
                            </span>
                          </button>
                        </td>
                        <td className="py-3 px-3 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                          {item.itemCode}
                        </td>
                        <td className="py-3 px-3 min-w-[200px] max-w-[340px]">
                          <div className="font-medium text-slate-900">
                            {lang === 'ar' ? item.descriptionAr : item.descriptionEn}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-end font-mono-num whitespace-nowrap">
                          {formatNumber(item.contractQty, 0)} {item.unit}
                        </td>
                        <td className="py-3 px-3 text-end font-mono-num whitespace-nowrap">
                          {P(item.sellRateExclVat)}
                        </td>
                        {(() => {
                          const valueTone =
                            m.riskLevel === 'loss'
                              ? 'text-red-700'
                              : m.riskLevel === 'high' || m.riskLevel === 'medium'
                              ? 'text-violet-700'
                              : 'text-emerald-700';
                          return (
                            <>
                              <td className={`py-3 px-3 text-end font-mono-num font-semibold whitespace-nowrap ${valueTone}`}>
                                {M(m.totalDirectUnitCost)}
                                <span className="ms-1.5 text-[11px] font-medium">
                                  ({m.costRatioPct.toFixed(0)}%)
                                </span>
                                {isLaborRateAwaitingMaterials(state, item) && (
                                  <div
                                    className="text-[10px] font-semibold text-amber-700"
                                    title={
                                      lang === 'ar'
                                        ? 'سعر المقاول مبدئي حتى تُسعَّر مواد البند'
                                        : 'Contractor rate is provisional until the materials are priced'
                                    }
                                  >
                                    {lang === 'ar' ? 'سعر مبدئي' : 'Provisional — materials not priced'}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`py-3 px-3 text-end font-mono-num font-semibold whitespace-nowrap ${valueTone}`}
                              >
                                {formatCurrency(m.expectedProfitExclVat, currency)}
                              </td>
                            </>
                          );
                        })()}
                        <td className={`py-3 px-3 text-end whitespace-nowrap sticky end-0 ${isChecked ? 'bg-teal-50' : 'bg-white'}`}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setBriefData(buildBoqItemBrief(state, m, lang))}
                              title={lang === 'ar' ? 'ملخص البند' : 'Item Brief'}
                              aria-label={lang === 'ar' ? 'ملخص البند' : 'Item Brief'}
                              className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => gate('assign_partners', () => openAssignModal([item.id]))}
                              title={t(lang, 'assignModalTitle')}
                              className="p-1.5 text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                              aria-label={t(lang, 'assignModalTitle')}
                            >
                              <UserCheck className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => openEditBoq(item)}
                              className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-slate-100 rounded-md transition-colors"
                              aria-label={t(lang, 'editBoqItem')}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={async () => {
                                if (isDeleteBlocked('boq', item.id)) return;
                                const nDel = state.supplyDeliveries.filter((d) => d.boqItemId === item.id).length;
                                const nPm = state.progressMeasurements.filter((p) => p.boqItemId === item.id).length;
                                const nMat = m.materials.length;
                                const ok = await confirm({
                                  title: lang === 'ar' ? `حذف البند ${item.itemCode}؟` : `Delete ${item.itemCode}?`,
                                  message:
                                    nDel + nPm + nMat > 0
                                      ? lang === 'ar'
                                        ? `سيُحذف معه: ${nMat} مادة، ${nDel} توريد، ${nPm} قياس إنجاز.`
                                        : `Also removes ${nMat} materials, ${nDel} deliveries, and ${nPm} progress logs.`
                                      : undefined,
                                  confirmLabel: lang === 'ar' ? 'حذف البند' : 'Delete item',
                                  danger: true,
                                });
                                if (ok) onDeleteBoqItem(item.id);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                              aria-label={t(lang, 'deleteBoqItem')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expandable Material Breakdown with Per-Material Supplier Assignment */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={9} className="px-6 py-4">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
                              <div className="text-xs font-semibold text-slate-700">
                                {t(lang, 'materialBreakdown')} —{' '}
                                <span className="font-mono-num text-teal-700">{item.itemCode}</span>
                              </div>
                              {!isLaborOnly && (
                                <button
                                  type="button"
                                  onClick={() => gate('add_material', () => openAddMaterialDrawer(item.id))}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-white border border-teal-200 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{t(lang, 'addMaterial')}</span>
                                </button>
                              )}
                            </div>

                            {isLaborOnly ? (
                              <div className="text-xs text-slate-600 py-2">
                                {t(lang, 'laborOnlyNoMaterials')}
                              </div>
                            ) : (
                              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                                <table className="w-full text-xs text-start border-collapse">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                      <th className="py-2.5 px-3 text-start">{t(lang, 'materialName')}</th>
                                      <th className="py-2.5 px-3 text-start">{t(lang, 'assignedSupplierCol')}</th>
                                      <th className="py-2.5 px-3 text-end">
                                        {lang === 'ar' ? 'إجمالي الكمية' : 'Total Qty'}
                                      </th>
                                      <th className="py-2.5 px-3 text-end">{t(lang, 'approvedUnitPrice')}</th>
                                      <th className="py-2.5 px-3 text-end">
                                        {lang === 'ar' ? 'إجمالي التكلفة' : 'Total Cost'}
                                      </th>
                                      <th className="py-2.5 px-3 text-end">{t(lang, 'actions')}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {m.materials.length === 0 ? (
                                      <tr>
                                        <td colSpan={6} className="py-6 text-center text-slate-500">
                                          {lang === 'ar'
                                            ? 'لا توجد مواد مسجلة لهذا البند بعد.'
                                            : 'No recipe materials added for this item yet.'}
                                        </td>
                                      </tr>
                                    ) : (
                                      m.materials.map((mat) => {
                                        const totalReq = round2(item.contractQty * mat.qtyPerBoqUnit);
                                        const totalCost = lineAmounts(totalReq, mat.approvedUnitPriceExclVat, vatRate).incl;
                                        const supplierLabel =
                                          mat.assignedSupplierName || item.primarySupplierName;
                                        return (
                                          <tr key={mat.id} className="hover:bg-slate-50/70">
                                            <td className="py-2.5 px-3 font-semibold text-slate-900">
                                              {mat.materialName}
                                            </td>
                                            <td className="py-2.5 px-3 text-slate-700">
                                              {supplierLabel ? (
                                                <span>
                                                  {supplierLabel}
                                                  {!mat.assignedSupplierName && (
                                                    <span className="text-[11px] text-slate-400 ms-1">
                                                      ({lang === 'ar' ? 'رئيسي' : 'primary'})
                                                    </span>
                                                  )}
                                                </span>
                                              ) : (
                                                <span className="text-slate-400">—</span>
                                              )}
                                            </td>
                                            <td className="py-2.5 px-3 text-end font-mono-num text-slate-800">
                                              {formatNumber(totalReq)}{' '}
                                              <span className="text-slate-500">{mat.unit}</span>
                                            </td>
                                            <td className="py-2.5 px-3 text-end font-mono-num text-slate-800">
                                              {P(mat.approvedUnitPriceExclVat)}
                                            </td>
                                            <td className="py-2.5 px-3 text-end font-mono-num font-semibold text-slate-900">
                                              {formatCurrency(totalCost, currency)}
                                            </td>
                                            <td className="py-2.5 px-3 text-end">
                                              <div className="inline-flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() => openEditMaterialDrawer(mat)}
                                                  className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded transition-colors"
                                                  title={t(lang, 'editMaterialTitle')}
                                                  aria-label={t(lang, 'editMaterialTitle')}
                                                >
                                                  <Edit3 className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={async () => {
                                                    if (isDeleteBlocked('material', mat.id)) return;
                                                    const nDel = state.supplyDeliveries.filter((d) => d.materialId === mat.id).length;
                                                    const ok = await confirm({
                                                      title: lang === 'ar' ? `حذف المادة "${mat.materialName}"؟` : `Delete "${mat.materialName}"?`,
                                                      message:
                                                        nDel > 0
                                                          ? lang === 'ar'
                                                            ? `عليها ${nDel} توريد مسجل وسيُحذف معها. يمكنك التراجع خلال ثوانٍ.`
                                                            : `${nDel} deliveries will be removed too. Undo is available briefly.`
                                                          : undefined,
                                                      confirmLabel: lang === 'ar' ? 'حذف' : 'Delete',
                                                      danger: true,
                                                    });
                                                    if (ok) onDeleteMaterial(mat.id);
                                                  }}
                                                  className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                                                  aria-label={t(lang, 'delete')}
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            </td>
                                          </tr>
                                        );
                                      })
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
      {onSaveVariationOrder && onDeleteVariationOrder && onApplyVariationOrder && (
        <VariationOrdersDrawer
          open={voDrawerOpen}
          state={state}
          lang={lang}
          onClose={() => setVoDrawerOpen(false)}
          onSaveVariationOrder={onSaveVariationOrder}
          onDeleteVariationOrder={onDeleteVariationOrder}
          onApplyVariationOrder={onApplyVariationOrder}
        />
      )}
    </div>
  );
}
