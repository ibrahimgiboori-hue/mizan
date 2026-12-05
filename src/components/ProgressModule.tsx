import { AlertTriangle, Eye, FileText, Plus } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { SubView } from '../App';
import { t } from '../i18n';
import {
  ActiveTab,
  AlertActionTarget,
  DocumentStudioRequest,
  Language,
  PartnerProfile,
  ProgressMeasurement,
  ProjectState,
} from '../types';
import {
  computeAllBoqMetrics,
  computeItemProgressPositions,
  computeProjectAlerts,
  ItemProgressPosition,
  computeBoqItemMetrics,
  formatCurrency,
  formatNumber,
  getMeasurementPayable,
  getPartnerVatRate,
  isLaborRateAwaitingMaterials,
  round2,
  formatUnitPrice,
} from '../utils/calculations';
import { recallChoice, rememberChoice, todayLocal } from '../utils/date';
import { loadExcel } from '../utils/excelLazy';
import { getProjectPartnerNames } from '../utils/partners';
import { PartnerPicker } from './PartnerPicker';
import { QuickPartnerModal } from './QuickPartnerModal';
import {
  DetailsViewHeader,
  HeaderAction,
  FocusedEntryView,
  INPUT_CLS,
  LABEL_CLS,
  LedgerStatStrip,
  ProjectMeta,
  SectionHeader,
  ViewDetailsButton,
} from './ui/ArchitecturalKit';
import {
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
import { useWorkflowGate } from './ui/WorkflowGate';
import { computeContractorSettlementSummary } from '../utils/settlementLedger';
import { PositionCard, PositionRow } from './ui/PositionCard';
import { computeReportEligibility } from '../utils/reportEligibility';
import { computeClientCollectionsSummary } from '../utils/settlementLedger';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { buildProgressBrief } from '../utils/briefBuilders';
import { NumberInput } from './ui/NumberInput';
import { MeasurementSheet } from './MeasurementSheet';

interface ProgressModuleProps {
  state: ProjectState;
  lang: Language;
  /** Certificates already issued to the owner (archived client claims, by certificate name) */
  issuedClaimLabels?: string[];
  subView: SubView;
  onSubViewChange: (v: SubView) => void;
  onAddMeasurement: (measurement: ProgressMeasurement) => void;
  onUpdateMeasurement: (measurement: ProgressMeasurement) => void;
  onDeleteMeasurement: (id: string) => void;
  onSavePartner: (partner: PartnerProfile) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onCreateModuleReport?: (kind: 'progress_report', sourceTab: ActiveTab) => void;
  onOpenStudio?: (req: DocumentStudioRequest) => void;
  onExportReport?: () => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

type EntryState = { mode: 'new' } | { mode: 'edit'; id: string } | null;

export function ProgressModule({
  state,
  lang,
  subView,
  onSubViewChange,
  onAddMeasurement,
  onUpdateMeasurement,
  onDeleteMeasurement,
  onSavePartner,
  onNavigate,
  onCreateModuleReport,
  onOpenStudio,
  issuedClaimLabels = [],
  onExportReport,
  initialAction,
  onConsumeAction,
}: ProgressModuleProps) {
  const { confirm, toast } = useFeedback();
  const gate = useWorkflowGate();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const boqMetrics = useMemo(() => computeAllBoqMetrics(state), [state]);

  // details filters
  const [searchQuery, setSearchQuery] = useState('');
  const [contractorFilter, setContractorFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');
  /** When set, the details view is the page of one item or one contractor. */
  const [focusKind, setFocusKind] = useState<'item' | 'contractor' | null>(null);
  const [homeTab, setHomeTab] = useState<'items' | 'contractors'>('items');
  const openItemPage = (id: string) => {
    setFocusKind('item');
    setItemFilter(id);
    setContractorFilter('');
    setSearchQuery('');
    onSubViewChange('details');
  };
  const openContractorPage = (name: string) => {
    setFocusKind('contractor');
    setContractorFilter(name);
    setItemFilter('');
    setSearchQuery('');
    onSubViewChange('details');
  };
  const itemPositions = useMemo(() => computeItemProgressPositions(state), [state]);
  const lateItems = useMemo(
    () => new Set(computeProjectAlerts(state).filter((a) => a.category === 'progress_delay').map((a) => a.refCode)),
    [state]
  );
  const contractorPositions = useMemo(() => {
    const names = new Set(
      [...getProjectPartnerNames(state, 'subcontractor'), ...state.progressMeasurements.map((p) => p.subcontractorName)]
        .map((n) => n.trim())
        .filter(Boolean)
    );
    return Array.from(names)
      .map((name) => {
        const rows = state.progressMeasurements.filter((p) => p.subcontractorName.trim() === name);
        return {
          name,
          items: new Set(rows.map((p) => p.boqItemId)).size,
          lastDate: rows.map((p) => p.date).sort().pop() ?? '',
          ledger: computeContractorSettlementSummary(state, name),
        };
      })
      .sort((a, b) => b.ledger.netBalanceInclVat - a.ledger.netBalanceInclVat || b.ledger.totalEarnedInclVat - a.ledger.totalEarnedInclVat);
  }, [state]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [quickAddContractorOpen, setQuickAddContractorOpen] = useState(false);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);

  // entry form
  const [entry, setEntry] = useState<EntryState>(null);
  const [date, setDate] = useState(todayLocal());
  const [boqItemId, setBoqItemId] = useState('');
  const [phaseName, setPhaseName] = useState('');
  const [subcontractorName, setSubcontractorName] = useState('');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const openBoqMetrics = useMemo(
    () => boqMetrics.filter((m) => m.remainingQty > 0.001),
    [boqMetrics]
  );
  const openBoqItems = useMemo(
    () => openBoqMetrics.map((m) => m.boqItem),
    [openBoqMetrics]
  );

  // A certificate is closed to new measurements once it is collected or issued to the owner
  const settledClientPhases = useMemo(() => {
    const summary = computeClientCollectionsSummary(state);
    const closed = new Set(summary.phases.filter((p) => p.isSettled).map((p) => p.phaseName));
    for (const name of new Set(state.progressMeasurements.map((p) => p.phaseName))) {
      if (issuedClaimLabels.some((l) => l === name || l.startsWith(`${name} — `))) closed.add(name);
    }
    return closed;
  }, [state, issuedClaimLabels]);

  const knownPhases = useMemo(
    () =>
      Array.from(
        new Set(
          state.progressMeasurements
            .map((p) => p.phaseName)
            .filter((p) => Boolean(p) && !settledClientPhases.has(p))
        )
      ),
    [state.progressMeasurements, settledClientPhases]
  );
  const lastPhase = useMemo(() => {
    const sorted = [...state.progressMeasurements].sort((a, b) => b.date.localeCompare(a.date));
    const open = sorted.find((p) => p.phaseName && !settledClientPhases.has(p.phaseName));
    if (open) return open.phaseName;
    // Nothing open: suggest the next certificate number
    const count = new Set(state.progressMeasurements.map((p) => p.phaseName).filter(Boolean)).size;
    return lang === 'ar' ? `مستخلص ${count + 1}` : `Certificate ${count + 1}`;
  }, [state.progressMeasurements, settledClientPhases, lang]);
  /** The certificate and contractor of the entry just saved, for the next-step buttons. */
  const [lastSaved, setLastSaved] = useState<{ phase: string; contractor: string } | null>(null);
  // The measurement sheet: all open items of one certificate in one save
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetSaved, setSheetSaved] = useState<{ notice: string; phase: string; contractors: string[] } | null>(null);
  const openSheet = () => {
    if (state.boqItems.length > 0 && openBoqItems.length === 0) {
      toast(L('جميع بنود المشروع مكتملة التنفيذ (100%).', 'All project BOQ items are 100% completed.'), { type: 'info' });
      return;
    }
    setSheetSaved(null);
    setSheetOpen(true);
  };

  const getOpenSplitsFor = (id: string, excludeMeasurementId?: string) => {
    const item = state.boqItems.find((b) => b.id === id);
    const splits = item?.laborSplits ?? [];
    if (splits.length === 0) return [];
    const measurements = state.progressMeasurements.filter(
      (p) => p.boqItemId === id && p.id !== excludeMeasurementId
    );
    return splits.filter((sp) => {
      const done = measurements
        .filter((p) => p.subcontractorName === sp.subcontractorName)
        .reduce((s, p) => s + p.newlyExecutedQty, 0);
      return sp.allocatedQty - done > 0.001;
    });
  };

  const defaultContractorFor = (id: string, onlyOpen = false) => {
    const item = state.boqItems.find((b) => b.id === id);
    if (onlyOpen && (item?.laborSplits?.length ?? 0) > 0) {
      const openSplits = getOpenSplitsFor(id);
      if (openSplits.length > 0) return openSplits[0].subcontractorName;
    }
    return item?.laborSplits?.[0]?.subcontractorName ?? item?.laborSubcontractorName ?? '';
  };

  const openNewEntry = (presetBoqId?: string) => {
    if (state.boqItems.length > 0 && openBoqItems.length === 0) {
      toast(
        L('جميع بنود المشروع مكتملة التنفيذ (100%).', 'All project BOQ items are 100% completed.'),
        { type: 'info' }
      );
      return;
    }
    const remembered = recallChoice('progress_boq');
    const presetIsOpen = presetBoqId && openBoqItems.some((b) => b.id === presetBoqId);
    const startId = presetIsOpen
      ? presetBoqId
      : openBoqItems.some((b) => b.id === remembered)
      ? remembered
      : openBoqItems[0]?.id ?? '';
    setBoqItemId(startId);
    const rememberedSub = recallChoice('progress_sub');
    const item = state.boqItems.find((b) => b.id === startId);
    const openSplits = getOpenSplitsFor(startId);
    const splitNames =
      (item?.laborSplits?.length ?? 0) > 0
        ? (openSplits.length > 0 ? openSplits : item!.laborSplits!).map((s) => s.subcontractorName)
        : [];
    setSubcontractorName(
      !presetBoqId &&
        rememberedSub &&
        (splitNames.length === 0 || splitNames.includes(rememberedSub)) &&
        startId === remembered
        ? rememberedSub
        : defaultContractorFor(startId, true)
    );
    setDate(todayLocal());
    setPhaseName(lastPhase);
    setQty('');
    setNotes('');
    setSavedNotice(null);
    setFormError(null);
    setEntry({ mode: 'new' });
  };

  const openEditEntry = (pm: ProgressMeasurement) => {
    setBoqItemId(pm.boqItemId);
    setSubcontractorName(pm.subcontractorName);
    setDate(pm.date);
    setPhaseName(pm.phaseName);
    setQty(String(pm.newlyExecutedQty));
    setNotes(pm.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ mode: 'edit', id: pm.id });
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.intent === 'log_progress' && initialAction.boqItemId) {
      openNewEntry(initialAction.boqItemId);
    }
    onConsumeAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction?.nonce]);

  const totalPayableIncl = round2(boqMetrics.reduce((s, m) => s + m.subcontractorPayableInclVat, 0));
  const totalSell = boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0);
  // Value-weighted: a big item counts more than a small one
  const overallCompletionPct =
    totalSell > 0
      ? round2(boqMetrics.reduce((s, m) => s + m.completionPct * m.totalSellExclVat, 0) / totalSell)
      : 0;

  const docButton = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/60 rounded-lg whitespace-nowrap"
    >
      <FileText className="w-3.5 h-3.5" />
      {label}
    </button>
  );

  if (sheetOpen) {
    return (
      <MeasurementSheet
        key={sheetSaved?.notice ?? 'sheet'}
        lang={lang}
        state={state}
        defaultPhase={sheetSaved?.phase ?? lastPhase}
        knownPhases={knownPhases}
        onAddMeasurement={onAddMeasurement}
        onBack={() => {
          setSheetOpen(false);
          setSheetSaved(null);
        }}
        onSaved={(notice, phase, contractors) => setSheetSaved({ notice, phase, contractors })}
        savedNotice={sheetSaved?.notice}
        onDismissSavedNotice={() => setSheetSaved(null)}
        savedActions={
          onOpenStudio && sheetSaved ? (
            <>
              {docButton(L(`مستخلص المالك — ${sheetSaved.phase}`, `Owner certificate — ${sheetSaved.phase}`), () =>
                onOpenStudio({ kind: 'client_claim', presetPhase: sheetSaved.phase, sourceTab: 'progress' })
              )}
              {sheetSaved.contractors.map((c) => (
                <React.Fragment key={c}>
                  {docButton(L(`مستخلص المقاول — ${c}`, `Subcontractor certificate — ${c}`), () =>
                    onOpenStudio({ kind: 'contractor_statement', presetParty: c, presetPhase: sheetSaved.phase, sourceTab: 'progress' })
                  )}
                </React.Fragment>
              ))}
            </>
          ) : undefined
        }
      />
    );
  }

  // =====================================================================
  // ENTRY
  // =====================================================================
  if (entry) {
    const isEdit = entry.mode === 'edit';
    const editing = isEdit ? state.progressMeasurements.find((p) => p.id === entry.id) : undefined;
    const baseState: ProjectState = isEdit
      ? { ...state, progressMeasurements: state.progressMeasurements.filter((p) => p.id !== entry.id) }
      : state;
    const item = state.boqItems.find((b) => b.id === boqItemId);
    const splits = item?.laborSplits ?? [];
    const qtyNum = Number(qty) || 0;
    const payable = getMeasurementPayable(state, { boqItemId, subcontractorName, newlyExecutedQty: qtyNum });

    const priorForItem = baseState.progressMeasurements.filter((p) => p.boqItemId === boqItemId);
    const priorExecuted = round2(priorForItem.reduce((s, p) => s + p.newlyExecutedQty, 0));
    const priorByThis = priorForItem.filter((p) => p.subcontractorName === subcontractorName);
    const priorByThisQty = round2(priorByThis.reduce((s, p) => s + p.newlyExecutedQty, 0));
    const split = splits.find((s) => s.subcontractorName === subcontractorName);
    const capQty = split ? split.allocatedQty : item?.contractQty ?? 0;
    const capUsed = split ? priorByThisQty : priorExecuted;
    const remainingCap = round2(capQty - capUsed);
    const exceeds = qtyNum > 0 && qtyNum > remainingCap + 0.0001;

    // Item & contractor now, and after the quantity being typed
    const typed = item && subcontractorName && qtyNum > 0
      ? { id: '__typed__', date, boqItemId, phaseName, subcontractorName, newlyExecutedQty: qtyNum, notes: '' }
      : null;
    const afterState: ProjectState | null = typed
      ? { ...baseState, progressMeasurements: [...baseState.progressMeasurements, typed] }
      : null;
    const itemNow = item ? computeBoqItemMetrics(item, baseState) : undefined;
    const itemAfter = item && afterState ? computeBoqItemMetrics(item, afterState) : undefined;
    const subNow = subcontractorName ? computeContractorSettlementSummary(baseState, subcontractorName) : undefined;
    const subAfter = subcontractorName && afterState ? computeContractorSettlementSummary(afterState, subcontractorName) : undefined;
    const fq = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);
    const unitTxt = item?.unit ?? '';
    const execText = (m?: ReturnType<typeof computeBoqItemMetrics>) =>
      m ? L(`${fq(m.cumulativeExecutedQty)} من ${fq(m.boqItem.contractQty)} ${unitTxt} · ${m.completionPct.toFixed(0)}%`, `${fq(m.cumulativeExecutedQty)} of ${fq(m.boqItem.contractQty)} ${unitTxt} · ${m.completionPct.toFixed(0)}%`) : '';
    const progressRows: PositionRow[] = itemNow
      ? [
          { label: L('المنفذ في البند', 'Executed on item'), now: execText(itemNow), after: itemAfter ? execText(itemAfter) : undefined },
          ...(split
            ? [
                {
                  label: L('حصة المقاول', "Contractor's share"),
                  now: L(`${fq(priorByThisQty)} من ${fq(split.allocatedQty)} ${unitTxt}`, `${fq(priorByThisQty)} of ${fq(split.allocatedQty)} ${unitTxt}`),
                  after: typed ? L(`${fq(priorByThisQty + qtyNum)} من ${fq(split.allocatedQty)} ${unitTxt}`, `${fq(priorByThisQty + qtyNum)} of ${fq(split.allocatedQty)} ${unitTxt}`) : undefined,
                  tone: (exceeds ? 'red' : 'default') as PositionRow['tone'],
                },
              ]
            : []),
          ...(subNow
            ? [
                {
                  label: L('مستحقات المقاول', 'Contractor earned (incl. VAT)'),
                  now: formatNumber(subNow.totalEarnedInclVat),
                  after: subAfter ? formatNumber(subAfter.totalEarnedInclVat) : undefined,
                },
                { label: L('المدفوع للمقاول', 'Paid to contractor'), now: formatNumber(subNow.totalPaidInclVat), tone: 'emerald' as const },
                {
                  label: L('المستحق الآن', 'Due now'),
                  now: formatNumber(subNow.netBalanceInclVat),
                  after: subAfter ? formatNumber(subAfter.netBalanceInclVat) : undefined,
                  tone: ((subAfter ?? subNow).netBalanceInclVat > 0.01 ? 'red' : 'emerald') as PositionRow['tone'],
                },
              ]
            : []),
        ]
      : [];
    const progressWarnings: string[] = [];
    if (itemAfter && itemAfter.cumulativeExecutedQty > itemAfter.boqItem.contractQty + 0.001) {
      progressWarnings.push(
        L(
          `يتجاوز كمية العقد بـ ${fq(itemAfter.cumulativeExecutedQty - itemAfter.boqItem.contractQty)} ${unitTxt}؛ الزيادة لا تُطالب من المالك قبل أمر تغيير.`,
          `Exceeds the contract qty by ${fq(itemAfter.cumulativeExecutedQty - itemAfter.boqItem.contractQty)} ${unitTxt}; the excess is not billable without a variation.`
        )
      );
    } else if (split && exceeds) {
      progressWarnings.push(L('الكمية أكبر من المتبقي من حصة المقاول.', "Quantity exceeds the contractor's remaining share."));
    }
    // Materials come first: logging work fixes the contractor rate, which is still provisional without them
    const rateAwaitingMaterials = !isEdit && !!item && isLaborRateAwaitingMaterials(baseState, item);
    if (rateAwaitingMaterials && item) {
      progressWarnings.push(
        L(
          `سعر المقاول مبدئي (${formatUnitPrice(item.laborUnitRate, state.projectInfo.vatRate ?? 0.15)} للوحدة) لأن مواد البند غير مسعّرة.`,
          `Contractor rate is provisional (${formatUnitPrice(item.laborUnitRate, state.projectInfo.vatRate ?? 0.15)} per unit): materials are not priced.`
        )
      );
    }

    const close = () => {
      setEntry(null);
      setSavedNotice(null);
    };

    const submit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      if (!boqItemId) return setFormError(L('اختر البند.', 'Choose an item.'));
      const dErr = dateProblem(state, date, lang);
      if (dErr) return setFormError(dErr);
      if (!subcontractorName.trim()) return setFormError(L('اختر المقاول.', 'Choose the subcontractor.'));
      if (qtyNum <= 0) return setFormError(L('أدخل الكمية المنفذة.', 'Enter the executed quantity.'));
      if (rateAwaitingMaterials && item) {
        const ok = await confirm({
          title: L('مواد البند غير مسعّرة', 'Item materials not priced'),
          message: L(
            `سعر المقاول لهذا البند مبدئي (${formatUnitPrice(item.laborUnitRate, state.projectInfo.vatRate ?? 0.15)} للوحدة). تسجيل الإنجاز يعتمده.`,
            `The contractor rate on this item is provisional (${formatUnitPrice(item.laborUnitRate, state.projectInfo.vatRate ?? 0.15)} per unit). Logging work fixes it.`
          ),
          confirmLabel: L('اعتماد السعر وتسجيل الإنجاز', 'Approve rate and log work'),
          cancelLabel: L('العودة لتسعير المواد', 'Back to price materials'),
        });
        if (!ok) return;
      }
      const record: ProgressMeasurement = {
        id: editing?.id ?? `prog-${Date.now()}`,
        date,
        boqItemId,
        phaseName: phaseName.trim() || L('بدون مستخلص', 'No phase'),
        subcontractorName: subcontractorName.trim(),
        newlyExecutedQty: qtyNum,
        notes: notes.trim(),
      };
      if (isEdit) {
        onUpdateMeasurement(record);
        toast(L('تم حفظ تعديل القياس.', 'Measurement updated.'));
        close();
        return;
      }
      onAddMeasurement(record);
      setLastSaved({ phase: record.phaseName, contractor: record.subcontractorName });
      const itemCompletedNow = item ? priorExecuted + qtyNum >= item.contractQty - 0.001 : false;
      const splitCompletedNow = split ? priorByThisQty + qtyNum >= split.allocatedQty - 0.001 : false;
      const noticeMsg = L(
        `تم تسجيل ${formatNumber(qtyNum)} ${item?.unit ?? ''} للبند ${item?.itemCode ?? ''} ضمن «${record.phaseName}» — مستحق للمقاول ${subcontractorName.trim()} ${formatCurrency(payable.incl, currency)}.`,
        `Logged ${formatNumber(qtyNum)} ${item?.unit ?? ''} on ${item?.itemCode ?? ''} under "${record.phaseName}" — ${formatCurrency(payable.incl, currency)} due to ${subcontractorName.trim()}.`
      );
      if (itemCompletedNow) {
        const nextOpen = openBoqItems.find((b) => b.id !== boqItemId);
        if (!nextOpen) {
          toast(noticeMsg);
          close();
          return;
        }
        setBoqItemId(nextOpen.id);
        setSubcontractorName(defaultContractorFor(nextOpen.id, true));
        rememberChoice('progress_boq', nextOpen.id);
      } else {
        rememberChoice('progress_boq', boqItemId);
        if (splitCompletedNow) {
          const nextOpenSplit = getOpenSplitsFor(boqItemId).find(
            (sp) => sp.subcontractorName !== subcontractorName
          );
          if (nextOpenSplit) {
            setSubcontractorName(nextOpenSplit.subcontractorName);
            rememberChoice('progress_sub', nextOpenSplit.subcontractorName);
          }
        } else {
          rememberChoice('progress_sub', subcontractorName.trim());
        }
      }
      setSavedNotice(noticeMsg);
      setQty('');
      setNotes('');
    };

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل قياس إنجاز', 'Edit measurement') : t(lang, 'logMeasurement')}
        subtitle={item ? `${item.itemCode} · ${lang === 'ar' ? item.descriptionAr : item.descriptionEn}` : undefined}
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        savedActions={
          onOpenStudio && lastSaved ? (
            <>
              {lastSaved.contractor && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenStudio({
                      kind: 'contractor_statement',
                      presetParty: lastSaved.contractor,
                      presetPhase: lastSaved.phase,
                      sourceTab: 'progress',
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/60 rounded-lg whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {L(`مستخلص المقاول — ${lastSaved.contractor}`, `Subcontractor certificate — ${lastSaved.contractor}`)}
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenStudio({ kind: 'client_claim', presetPhase: lastSaved.phase, sourceTab: 'progress' })}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/60 rounded-lg whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                {L(`مستخلص المالك — ${lastSaved.phase}`, `Owner certificate — ${lastSaved.phase}`)}
              </button>
            </>
          ) : undefined
        }
        preview={
          item ? (
            <PositionCard
              lang={lang}
              title={`${item.itemCode} · ${(lang === 'ar' ? item.descriptionAr : item.descriptionEn) || ''}`}
              subtitle={subcontractorName || undefined}
              rows={progressRows}
              warnings={progressWarnings}
              onDetails={() => {
                setItemFilter(boqItemId);
                setContractorFilter('');
                setSearchQuery('');
                close();
                onSubViewChange('details');
              }}
            />
          ) : undefined
        }
      >
        <form onSubmit={submit} className="p-6 space-y-5" noValidate>
          {(() => {
            const selectableBoqItems = isEdit ? state.boqItems : openBoqItems;
            const openSplits = isEdit ? splits : getOpenSplitsFor(boqItemId);
            const selectableSplits = isEdit ? splits : openSplits.length > 0 ? openSplits : splits;
            return (
              <>
          <div>
            <label className={LABEL_CLS}>{t(lang, 'boqItem')}</label>
            <select
              value={boqItemId}
              onChange={(e) => {
                setBoqItemId(e.target.value);
                setSubcontractorName(defaultContractorFor(e.target.value, !isEdit));
              }}
              className={INPUT_CLS}
            >
              {selectableBoqItems.map((b) => {
                const bm = boqMetrics.find((m) => m.boqItem.id === b.id);
                return (
                  <option key={b.id} value={b.id}>
                    {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                    {!isEdit && bm ? ` (${L('متبقي', 'rem.')} ${formatNumber(bm.remainingQty, 0)} ${b.unit})` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className={LABEL_CLS}>{t(lang, 'subcontractor')}</label>
            {selectableSplits.length > 0 ? (
              <select value={subcontractorName} onChange={(e) => setSubcontractorName(e.target.value)} className={INPUT_CLS}>
                {selectableSplits.map((sp) => {
                  const done = priorForItem
                    .filter((p) => p.subcontractorName === sp.subcontractorName)
                    .reduce((s, p) => s + p.newlyExecutedQty, 0);
                  const rem = round2(Math.max(0, sp.allocatedQty - done));
                  return (
                    <option key={sp.id} value={sp.subcontractorName}>
                      {sp.subcontractorName} — {L(`متبقي ${formatNumber(rem, 0)} من ${formatNumber(sp.allocatedQty, 0)}`, `${formatNumber(rem, 0)} of ${formatNumber(sp.allocatedQty, 0)} left`)} {item?.unit}
                    </option>
                  );
                })}
              </select>
            ) : (
              <PartnerPicker
                state={state}
                lang={lang}
                role="subcontractor"
                value={subcontractorName}
                onChange={setSubcontractorName}
                onSavePartner={onSavePartner}
                required
              />
            )}
          </div>
              </>
            );
          })()}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>
                {t(lang, 'newlyExecutedQty')} {item ? `(${item.unit})` : ''}
              </label>
              <NumberInput
                inputMode="decimal"
                step="any"
                min="0"
                autoFocus
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className={`${INPUT_CLS} font-mono-num`}
              />
              {item && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {L('المتبقي', 'Remaining')}: <span className="font-mono-num">{formatNumber(Math.max(0, remainingCap))}</span> {item.unit}
                  {split ? ` ${L('(حصة المقاول)', '(contractor share)')}` : ''}
                </p>
              )}
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'measurementDate')}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'phaseName')}</label>
              <input
                type="text"
                list="mizan-phases"
                value={phaseName}
                onChange={(e) => setPhaseName(e.target.value)}
                className={INPUT_CLS}
              />
              <datalist id="mizan-phases">
                {knownPhases.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>

          {exceeds && (
            <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {L(
                  `الكمية أكبر من المتبقي (${formatNumber(remainingCap)} ${item?.unit ?? ''}). تأكد منها قبل الحفظ.`,
                  `Quantity exceeds the remaining ${formatNumber(remainingCap)} ${item?.unit ?? ''}. Double-check before saving.`
                )}
              </span>
            </div>
          )}

          <div>
            <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT_CLS} />
          </div>

          <FieldError message={formError} />

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600">
              {t(lang, 'payablePreview')}:{' '}
              <strong className="font-mono-num text-slate-900">{formatCurrency(payable.incl, currency)}</strong>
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

  const logButton = (
    <HeaderAction
      icon={Plus}
      tone="primary"
      onClick={() => gate('log_progress', openSheet)}
      label={t(lang, 'logMeasurement')}
    />
  );

  // =====================================================================
  // DETAILS
  // =====================================================================
  if (subView === 'details') {
    const contractors = getProjectPartnerNames(state, 'subcontractor');
    const q = searchQuery.trim().toLowerCase();
    const filtered = state.progressMeasurements
      .filter((pm) => {
        if (contractorFilter && pm.subcontractorName !== contractorFilter) return false;
        if (itemFilter && pm.boqItemId !== itemFilter) return false;
        if (!inDateRange(pm.date, dateFrom, dateTo)) return false;
        if (q) {
          const boq = state.boqItems.find((b) => b.id === pm.boqItemId);
          const hay = `${boq?.itemCode ?? ''} ${pm.phaseName} ${pm.subcontractorName} ${pm.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
    const rows = filtered.map((pm) => ({ pm, boq: state.boqItems.find((b) => b.id === pm.boqItemId), pay: getMeasurementPayable(state, pm) }));
    const focusItem = focusKind === 'item' ? itemPositions.find((p) => p.boqItem.id === itemFilter) : undefined;
    const focusContractor = focusKind === 'contractor' ? contractorPositions.find((c) => c.name === contractorFilter) : undefined;
    const fq = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);
    const fIncl = round2(rows.reduce((s, r) => s + r.pay.incl, 0));
    const fExcl = round2(rows.reduce((s, r) => s + r.pay.excl, 0));

    const handleExport = async () => {
      const { exportCustomReport } = await loadExcel();
      exportCustomReport(
        2,
        state,
        { specificDate: '', dateFrom, dateTo, boqItemId: itemFilter, supplierName: '', subcontractorName: contractorFilter },
        lang
      );
      onExportReport?.();
    };

    return (
      <div className="space-y-5">
        <PrintHeader
          title={`${focusItem ? focusItem.boqItem.itemCode : focusContractor ? focusContractor.name : t(lang, 'progressTitle')} — ${lang === 'ar' ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn}`}
          subtitle={`${state.projectInfo.quotationRef}${contractorFilter ? ` · ${contractorFilter}` : ''}${dateFrom || dateTo ? ` · ${dateFrom || '…'} → ${dateTo || '…'}` : ''}`}
        />
        <DetailsViewHeader
          lang={lang}
          title={
            focusItem
              ? `${focusItem.boqItem.itemCode} · ${(lang === 'ar' ? focusItem.boqItem.descriptionAr : focusItem.boqItem.descriptionEn) || ''}`
              : focusContractor
              ? focusContractor.name
              : L('سجل قياسات الإنجاز', 'Progress measurement records')
          }
          onBack={() => {
            setFocusKind(null);
            setItemFilter('');
            setContractorFilter('');
            onSubViewChange('home');
          }}
          actions={<ExportPrintButtons lang={lang} onExport={handleExport} />}
          primary={
            focusItem ? (
              <HeaderAction
                icon={Plus}
                tone="primary"
                onClick={() => gate('log_progress', () => openNewEntry(focusItem.boqItem.id))}
                label={t(lang, 'logMeasurement')}
              />
            ) : (
              logButton
            )
          }
        />

        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className={`flex flex-wrap items-center gap-3 ${focusKind ? 'hidden' : ''}`}>
            <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder={t(lang, 'searchProgress')} />
            <select value={itemFilter} onChange={(e) => setItemFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg max-w-[280px]">
              <option value="">{t(lang, 'allItems')}</option>
              {state.boqItems.map((b) => (
                <option key={b.id} value={b.id}>
                  {(lang === 'ar' ? b.descriptionAr : b.descriptionEn) || b.itemCode} ({b.itemCode})
                </option>
              ))}
            </select>
            <select
              value={contractorFilter}
              onChange={(e) => setContractorFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg max-w-[260px]"
            >
              <option value="">{L('كل المقاولين', 'All subcontractors')}</option>
              {contractors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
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

        {focusItem && (
          <div className="max-w-xl">
            <PositionCard
              lang={lang}
              title={L('ملخص البند', 'Item summary')}
              rows={[
                {
                  label: L('المنفذ', 'Executed'),
                  now: L(
                    `${fq(focusItem.executedQty)} من ${fq(focusItem.boqItem.contractQty)} ${focusItem.boqItem.unit} · ${focusItem.completionPct.toFixed(0)}%`,
                    `${fq(focusItem.executedQty)} of ${fq(focusItem.boqItem.contractQty)} ${focusItem.boqItem.unit} · ${focusItem.completionPct.toFixed(0)}%`
                  ),
                  tone: focusItem.isOverContract ? 'red' : 'default',
                },
                { label: L('عدد القياسات', 'Measurements'), now: String(focusItem.measurements) },
                { label: L('المقاولون', 'Contractors'), now: focusItem.contractors.join('، ') || '—' },
                { label: L('قيمة الأعمال المنفذة', 'Billable to client (incl. VAT)'), now: formatNumber(focusItem.billableInclVat) },
                { label: L('مستحقات المقاولين', 'Contractor dues (incl. VAT)'), now: formatNumber(focusItem.earnedInclVat) },
                {
                  label: focusItem.laborBudgetExclVat > 0
                    ? L(`من ميزانية المصنعية (${formatNumber(focusItem.laborBudgetExclVat, 0)})`, `Of labor budget (${formatNumber(focusItem.laborBudgetExclVat, 0)})`)
                    : L('من ميزانية المصنعية', 'Of labor budget'),
                  now: focusItem.laborBudgetExclVat > 0 ? `${focusItem.laborUsedPct.toFixed(0)}%` : '—',
                  tone: focusItem.laborUsedPct > 100 ? 'red' : 'default',
                },
              ]}
              warnings={lateItems.has(focusItem.boqItem.itemCode) ? [L('الإنجاز في هذا البند متأخر.', 'Progress on this item is behind.')] : []}
            />
          </div>
        )}
        {focusContractor && (
          <div className="max-w-xl">
            <PositionCard
              lang={lang}
              title={L('ملخص المقاول', 'Contractor summary')}
              rows={[
                { label: L('البنود', 'Items'), now: String(focusContractor.items) },
                { label: L('المستحقات', 'Earned'), now: formatNumber(focusContractor.ledger.totalEarnedInclVat) },
                ...(focusContractor.ledger.totalRetentionInclVat > 0.01
                  ? [{ label: L('المحتجز', 'Retention'), now: formatNumber(focusContractor.ledger.totalRetentionInclVat) }]
                  : []),
                { label: L('المدفوع', 'Paid'), now: formatNumber(focusContractor.ledger.totalPaidInclVat), tone: 'emerald' as const },
                {
                  label: L('المستحق الآن', 'Due now'),
                  now: formatNumber(focusContractor.ledger.netBalanceInclVat),
                  tone: (focusContractor.ledger.netBalanceInclVat > 0.01 ? 'red' : 'emerald') as PositionRow['tone'],
                },
                { label: L('آخر قياس', 'Last measurement'), now: focusContractor.lastDate || '—' },
              ]}
            />
          </div>
        )}
        {!focusKind && (
        <LedgerStatStrip
          items={[
            { label: L('عدد القياسات', 'Measurements'), value: String(filtered.length) },
            { label: L('المستحق', 'Earned'), value: formatCurrency(fIncl, currency), tone: 'teal' },
            { label: L('قبل الضريبة', 'Before VAT'), value: formatCurrency(fExcl, currency), subValue: `${L('الضريبة', 'VAT')} ${formatCurrency(round2(fIncl - fExcl), currency)}` },
          ]}
        />
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className={`${TH} text-start`}>{t(lang, 'measurementDate')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'boqItem')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'subcontractor')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'phaseName')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'newlyExecutedQty')}</th>
                  <th className={`${TH} text-end`}>{L('المستحق', 'Earned')}</th>
                  <th className={`${TH} text-end no-print sticky end-0 bg-slate-50`}>{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  rows.map(({ pm, boq, pay }) => {
                    const boqTitle = boq
                      ? (lang === 'ar' ? boq.descriptionAr : boq.descriptionEn) || boq.itemCode
                      : '—';
                    return (
                    <tr key={pm.id} className="hover:bg-slate-50/70">
                      <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{pm.date}</td>
                      <td className={`${TD} min-w-[170px] max-w-[260px]`}>
                        <div className="font-semibold text-slate-900 leading-snug">{boqTitle}</div>
                      </td>
                      <td className={`${TD} min-w-[160px] max-w-[240px] text-slate-800`}>{pm.subcontractorName}</td>
                      <td className={`${TD} text-slate-700 whitespace-nowrap`}>{pm.phaseName}</td>
                      <td className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap`}>
                        {formatNumber(pm.newlyExecutedQty)} {boq?.unit}
                      </td>
                      <td className={`${TD} text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap`}>
                        {formatCurrency(pay.incl, currency)}
                      </td>
                      <td className={`${TD} text-end whitespace-nowrap no-print sticky end-0 bg-white`}>
                        <RowActions
                          lang={lang}
                          onEdit={() => openEditEntry(pm)}
                          onDelete={async () => {
                            const after = computeContractorSettlementSummary(
                              { ...state, progressMeasurements: state.progressMeasurements.filter((x) => x.id !== pm.id) },
                              pm.subcontractorName
                            );
                            const overpaid = after.netBalanceInclVat < -0.01 ? -after.netBalanceInclVat : 0;
                            const ok = await confirm({
                              title: L('حذف هذا القياس؟', 'Delete this measurement?'),
                              message:
                                `${boqTitle} · ${pm.date} · ${formatNumber(pm.newlyExecutedQty)} ${boq?.unit ?? ''} · ${pm.subcontractorName}` +
                                (overpaid > 0
                                  ? L(
                                      ` — تنبيه: سيصبح المدفوع للمقاول أكثر من مستحقاته بمبلغ ${formatCurrency(overpaid, currency)}.`,
                                      ` — Warning: the contractor will be overpaid by ${formatCurrency(overpaid, currency)}.`
                                    )
                                  : ''),
                              confirmLabel: L('حذف', 'Delete'),
                              danger: true,
                            });
                            if (ok) onDeleteMeasurement(pm.id);
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setBriefData(buildProgressBrief(state, pm, lang))}
                            className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                            title={L('بطاقة مختصرة', 'Quick Brief')}
                            aria-label={L('بطاقة مختصرة', 'Quick Brief')}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </RowActions>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
      </div>
    );
  }

  // =====================================================================
  // HOME
  // =====================================================================
  const reportElig = computeReportEligibility(state);

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'progressTitle')}
        meta={<ProjectMeta quotationRef={state.projectInfo.quotationRef} clientName={state.projectInfo.clientName} />}
        actions={
          onOpenStudio && (
            <>
              <HeaderAction
                icon={FileText}
                disabled={!reportElig.clientClaim.available}
                title={reportElig.clientClaim.available ? undefined : L('لا توجد بيانات', 'No data currently available')}
                onClick={() => onOpenStudio({ kind: 'client_claim', sourceTab: 'progress' })}
                label={L('مستخلص المالك', 'Owner certificate')}
              />
              <HeaderAction
                icon={FileText}
                disabled={!reportElig.contractorStatement.available}
                title={reportElig.contractorStatement.available ? undefined : L('لا توجد بيانات', 'No data currently available')}
                onClick={() => onOpenStudio({ kind: 'contractor_statement', sourceTab: 'progress' })}
                label={L('مستخلص مقاول', 'Subcontractor certificate')}
              />
            </>
          )
        }
        primary={logButton}
        reports={
        (onCreateModuleReport || onOpenStudio) && (
            <ModuleReportsMenu
              lang={lang}
              items={[
                ...(onOpenStudio
                  ? [
                      {
                        id: 'prog-claim',
                        kind: 'letter' as const,
                        label: L('مستخلص المالك', 'Owner progress certificate (IPC)'),
                        disabled: !reportElig.clientClaim.available,
                        onSelect: () => onOpenStudio({ kind: 'client_claim', sourceTab: 'progress' }),
                      },
                      {
                        id: 'prog-sub-stmt',
                        kind: 'letter' as const,
                        label: L('مستخلص مقاول', 'Subcontractor certificate'),
                        disabled: !reportElig.contractorStatement.available,
                        onSelect: () => onOpenStudio({ kind: 'contractor_statement', sourceTab: 'progress' }),
                      },
                    ]
                  : []),
                ...(onCreateModuleReport
                  ? [
                      {
                        id: 'prog-rpt',
                        kind: 'report' as const,
                        label: L('تقرير الإنجاز', 'Progress & Payables Report'),
                        disabled: !reportElig.moduleReports.progress_report.available,
                        onSelect: () => onCreateModuleReport('progress_report', 'progress'),
                      },
                    ]
                  : []),
              ]}
            />
          )
        }
        tabs={[
          { id: 'items', label: L('حسب البند', 'By item'), count: itemPositions.length },
          { id: 'contractors', label: L('حسب المقاول', 'By contractor'), count: contractorPositions.length },
        ]}
        activeTab={homeTab}
        onTabChange={(id) => setHomeTab(id as 'items' | 'contractors')}
      />

      <QuickPartnerModal
        open={quickAddContractorOpen}
        role="subcontractor"
        lang={lang}
        onClose={() => setQuickAddContractorOpen(false)}
        onSavePartner={onSavePartner}
      />

      <LedgerStatStrip
        items={[
          {
            label: t(lang, 'completionPct'),
            value: `${overallCompletionPct.toFixed(1)}%`,
            tone: 'teal',
            progressPct: overallCompletionPct,
          },
          {
            label: L('قيمة الأعمال المنفذة', 'Billable to client'),
            value: formatCurrency(round2(itemPositions.reduce((s, p) => s + p.billableInclVat, 0)), currency),
            subValue: L(
              `قبل الضريبة ${formatNumber(round2(itemPositions.reduce((s, p) => s + p.billableExclVat, 0)))}`,
              `${formatNumber(round2(itemPositions.reduce((s, p) => s + p.billableExclVat, 0)))} before VAT`
            ),
          },
          {
            label: L('مستحقات المقاولين', 'Contractor dues'),
            value: formatCurrency(totalPayableIncl, currency),
          },
          {
            label: L('المتبقي للمقاولين', 'Due to contractors now'),
            value: formatCurrency(round2(contractorPositions.reduce((s, c) => s + Math.max(0, c.ledger.netBalanceInclVat), 0)), currency),
            tone: contractorPositions.some((c) => c.ledger.netBalanceInclVat > 0.01) ? 'red' : 'emerald',
          },
        ]}
      />

      {homeTab === 'items' ? (
        <ItemsProgressTable lang={lang} positions={itemPositions} lateItems={lateItems} onOpen={openItemPage} />
      ) : (
        <ContractorsProgressTable lang={lang} positions={contractorPositions} onOpen={openContractorPage} />
      )}

      <ViewDetailsButton
        lang={lang}
        count={state.progressMeasurements.length}
        onClick={() => {
          setFocusKind(null);
          setItemFilter('');
          setContractorFilter('');
          setSearchQuery('');
          onSubViewChange('details');
        }}
      />
    </div>
  );
}

const fmtQ = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);

/** One line per BOQ item: execution, value to the client, contractor dues and labor-budget share. */
function ItemsProgressTable({
  lang,
  positions,
  lateItems,
  onOpen,
}: {
  lang: Language;
  positions: ItemProgressPosition[];
  lateItems: Set<string>;
  onOpen: (id: string) => void;
}) {
  const ar = lang === 'ar';
  if (positions.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-start border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className={`${TH} text-start`}>{ar ? 'البند' : 'Item'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المنفذ' : 'Executed'}</th>
              <th className={`${TH} text-end`}>{ar ? 'للمالك' : 'Billable'}</th>
              <th className={`${TH} text-end`}>{ar ? 'مستحقات المقاولين' : 'Contractor dues'}</th>
              <th className={`${TH} text-end`}>{ar ? 'من ميزانية المصنعية' : 'Of labor budget'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {positions.map((p) => {
              const late = lateItems.has(p.boqItem.itemCode);
              return (
                <tr key={p.boqItem.id} onClick={() => onOpen(p.boqItem.id)} className="cursor-pointer hover:bg-slate-50/70">
                  <td className={`${TD} min-w-[220px]`}>
                    <div className="font-medium text-slate-900 leading-snug">
                      <span className="font-mono-num text-slate-500">{p.boqItem.itemCode}</span>{' '}
                      {(ar ? p.boqItem.descriptionAr : p.boqItem.descriptionEn) || ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.contractors.length > 0 ? p.contractors.join('، ') : ar ? 'لم يبدأ' : 'Not started'}
                      {late && <span className="text-amber-800 font-semibold">{ar ? ' · متأخر' : ' · behind'}</span>}
                    </div>
                  </td>
                  <td className={`${TD} text-end whitespace-nowrap`}>
                    <div className={`font-mono-num ${p.isOverContract ? 'text-red-700 font-semibold' : 'text-slate-700'}`}>
                      {ar
                        ? `${fmtQ(p.executedQty)} من ${fmtQ(p.boqItem.contractQty)} ${p.boqItem.unit}`
                        : `${fmtQ(p.executedQty)} of ${fmtQ(p.boqItem.contractQty)} ${p.boqItem.unit}`}
                    </div>
                    <div className="mt-1 h-1 w-24 ms-auto bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-teal-600" style={{ width: `${Math.min(100, p.completionPct)}%` }} />
                    </div>
                  </td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{p.billableInclVat > 0 ? formatNumber(p.billableInclVat) : '—'}</td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{p.earnedInclVat > 0 ? formatNumber(p.earnedInclVat) : '—'}</td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap font-semibold ${p.laborUsedPct > 100 ? 'text-red-700' : 'text-slate-700'}`}>
                    {p.laborBudgetExclVat > 0 ? `${p.laborUsedPct.toFixed(0)}%` : '—'}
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

/** One line per contractor: dues, payments and what is due now. */
function ContractorsProgressTable({
  lang,
  positions,
  onOpen,
}: {
  lang: Language;
  positions: Array<{ name: string; items: number; lastDate: string; ledger: ReturnType<typeof computeContractorSettlementSummary> }>;
  onOpen: (name: string) => void;
}) {
  const ar = lang === 'ar';
  if (positions.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-start border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className={`${TH} text-start`}>{ar ? 'المقاول' : 'Contractor'}</th>
              <th className={`${TH} text-end`}>{ar ? 'البنود' : 'Items'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المستحقات' : 'Earned'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المدفوع' : 'Paid'}</th>
              <th className={`${TH} text-end`}>{ar ? 'المستحق الآن' : 'Due now'}</th>
              <th className={`${TH} text-end`}>{ar ? 'آخر قياس' : 'Last'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {positions.map((c) => (
              <tr key={c.name} onClick={() => onOpen(c.name)} className="cursor-pointer hover:bg-slate-50/70">
                <td className={`${TD} min-w-[200px] font-medium text-slate-900`}>{c.name}</td>
                <td className={`${TD} text-end font-mono-num`}>{c.items || '—'}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{formatNumber(c.ledger.totalEarnedInclVat)}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap text-emerald-700`}>{formatNumber(c.ledger.totalPaidInclVat)}</td>
                <td className={`${TD} text-end font-mono-num whitespace-nowrap font-semibold ${c.ledger.netBalanceInclVat > 0.01 ? 'text-red-700' : c.ledger.netBalanceInclVat < -0.01 ? 'text-amber-700' : 'text-slate-400'}`}>
                  {Math.abs(c.ledger.netBalanceInclVat) > 0.01 ? formatNumber(c.ledger.netBalanceInclVat) : '—'}
                </td>
                <td className={`${TD} text-end font-mono-num text-xs text-slate-500 whitespace-nowrap`}>{c.lastDate || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
