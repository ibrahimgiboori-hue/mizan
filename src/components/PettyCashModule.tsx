import { ArrowRightLeft, Building2, CheckCircle2, CopyPlus, Eye, Plus, Printer, ShieldAlert, Users } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { SubView } from '../App';
import { t } from '../i18n';
import {
  ActiveTab,
  AlertActionTarget,
  DirectExpense,
  ExpenseVatMode,
  Language,
  PettyCashCustody,
  PettyCashExpense,
  ProjectState,
  SiteSupervisor,
  SupervisorClearancePayload,
} from '../types';
import {
  buildExpenseAmountFields,
  computeDirectExpensesSummary,
  computePettyCashSummary,
  expenseInclVat,
  formatCurrency,
  formatNumber,
  getCustodyPosition,
  getExpenseAmounts,
  round2,
} from '../utils/calculations';
import {
  getDefaultVatModeForCategory,
  getDirectExpenseCategoryOptions,
  getExpenseCategoryOptions,
  localizeCategory,
} from '../utils/categories';
import { recallChoice, rememberChoice, todayLocal } from '../utils/date';
import { loadExcel } from '../utils/excelLazy';
import { computeCustodyImpactPreview, computeExpenseImpactPreview } from '../utils/impactPreview';
import { getAllProjectSupervisors, SupervisorsManagerDrawer } from './SupervisorsManagerDrawer';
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
import { PositionCard } from './ui/PositionCard';
import { computeReportEligibility } from '../utils/reportEligibility';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';
import { buildCustodyBrief } from '../utils/briefBuilders';
import { NumberInput } from './ui/NumberInput';

interface PettyCashModuleProps {
  state: ProjectState;
  lang: Language;
  subView: SubView;
  onSubViewChange: (v: SubView) => void;
  onIssueCustody: (custody: PettyCashCustody) => void;
  onUpdateCustody: (custody: PettyCashCustody) => void;
  onSettleCustody: (custodyId: string, mode: 'Settled' | 'Carried Forward', date: string) => void;
  /** Settlement statement of a settled / carried-forward custody */
  onPrintSettlement?: (custodyId: string) => void;
  onAddExpense: (expense: PettyCashExpense) => void;
  onUpdateExpense: (expense: PettyCashExpense) => void;
  onDeleteExpense: (id: string) => void;
  onAddDirectExpense?: (expense: DirectExpense) => void;
  onUpdateDirectExpense?: (expense: DirectExpense) => void;
  onDeleteDirectExpense?: (id: string) => void;
  onSaveSupervisor: (sup: SiteSupervisor) => void;
  onClearSupervisor: (payload: SupervisorClearancePayload) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onCreateModuleReport?: (kind: 'petty_cash_report', sourceTab: ActiveTab) => void;
  onExportReport?: () => void;
  initialAction?: (AlertActionTarget & { nonce: number }) | null;
  onConsumeAction?: () => void;
}

type EntryState =
  | { kind: 'custody'; id?: string }
  | { kind: 'expense'; id?: string }
  | { kind: 'direct'; id?: string }
  | null;

export function PettyCashModule({
  state,
  lang,
  subView,
  onSubViewChange,
  onIssueCustody,
  onUpdateCustody,
  onSettleCustody,
  onPrintSettlement,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onAddDirectExpense,
  onUpdateDirectExpense,
  onDeleteDirectExpense,
  onSaveSupervisor,
  onClearSupervisor,
  onNavigate,
  onCreateModuleReport,
  onExportReport,
  initialAction,
  onConsumeAction,
}: PettyCashModuleProps) {
  const { confirm, toast } = useFeedback();
  const gate = useWorkflowGate();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;
  const summary = computePettyCashSummary(state);
  const directSummary = computeDirectExpensesSummary(state);

  const [supervisorsDrawerOpen, setSupervisorsDrawerOpen] = useState(false);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);
  const projectSupervisors = useMemo(() => getAllProjectSupervisors(state), [state]);
  const activeSupervisors = useMemo(
    () => projectSupervisors.filter((s) => s.status === 'active'),
    [projectSupervisors]
  );
  const clearedSupervisorNames = useMemo(
    () =>
      new Set(
        projectSupervisors
          .filter((s) => s.status === 'cleared' || s.status === 'preliminary_cleared')
          .map((s) => s.name.trim())
      ),
    [projectSupervisors]
  );

  const custodySpent = (custodyId: string) =>
    round2(state.pettyCashExpenses.filter((e) => e.custodyId === custodyId).reduce((s, e) => s + expenseInclVat(e, vatRate), 0));

  const activeCustodies = state.pettyCashCustodies.filter(
    (c) => c.status === 'Active' && !clearedSupervisorNames.has(c.supervisorName.trim())
  );
  const closedCustodies = state.pettyCashCustodies
    .filter((c) => c.status !== 'Active')
    .sort((a, b) => (b.settlementDate || b.date).localeCompare(a.settlementDate || a.date))
    .slice(0, 5);

  // filters (details)
  const [searchQuery, setSearchQuery] = useState('');
  const [custodyFilter, setCustodyFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [highlightedCustodyId, setHighlightedCustodyId] = useState<string | null>(null);

  // entry
  const [entry, setEntry] = useState<EntryState>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // custody fields
  const [custodyRef, setCustodyRef] = useState('');
  const [custodyDate, setCustodyDate] = useState(todayLocal());
  const [supervisorName, setSupervisorName] = useState('');
  const [issuedAmount, setIssuedAmount] = useState('');
  const [custodyNotes, setCustodyNotes] = useState('');

  // expense fields
  const [expCustodyId, setExpCustodyId] = useState('');
  const [expDate, setExpDate] = useState(todayLocal());
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState('');
  const [expReceipt, setExpReceipt] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expVatMode, setExpVatMode] = useState<ExpenseVatMode>('incl');
  const [expNotes, setExpNotes] = useState('');
  const [expPayee, setExpPayee] = useState('');
  const [expenseSourceFilter, setExpenseSourceFilter] = useState<'all' | 'custody' | 'direct'>('all');

  const usedCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...getExpenseCategoryOptions(lang),
          ...state.pettyCashExpenses.map((e) => localizeCategory(e.category, lang)).filter(Boolean),
        ])
      ),
    [state.pettyCashExpenses, lang]
  );

  const directCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...getDirectExpenseCategoryOptions(lang),
          ...(state.directExpenses ?? []).map((e) => localizeCategory(e.category, lang)).filter(Boolean),
        ])
      ),
    [state.directExpenses, lang]
  );

  const nextCustodyRef = () => {
    const year = new Date().getFullYear();
    const used = new Set(state.pettyCashCustodies.map((c) => c.custodyRef));
    let n = state.pettyCashCustodies.length + 1;
    let ref = `PC-${year}-${String(n).padStart(3, '0')}`;
    while (used.has(ref)) {
      n += 1;
      ref = `PC-${year}-${String(n).padStart(3, '0')}`;
    }
    return ref;
  };

  const openNewCustody = () => {
    setCustodyRef(nextCustodyRef());
    setCustodyDate(todayLocal());
    setSupervisorName(activeSupervisors[0]?.name ?? '');
    setIssuedAmount('');
    setCustodyNotes('');
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'custody' });
  };

  const openEditCustody = (c: PettyCashCustody) => {
    setCustodyRef(c.custodyRef);
    setCustodyDate(c.date);
    setSupervisorName(c.supervisorName);
    setIssuedAmount(String(c.issuedAmountInclVat));
    setCustodyNotes(c.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'custody', id: c.id });
  };

  const openNewExpense = (custodyId?: string) => {
    const remembered = recallChoice('petty_custody');
    setExpCustodyId(
      custodyId ?? (activeCustodies.some((c) => c.id === remembered) ? remembered : activeCustodies[0]?.id ?? '')
    );
    setExpDate(todayLocal());
    setExpDesc('');
    // Each receipt is classified on its own: the category decides the budget line it is charged to
    setExpCat('');
    setExpReceipt('');
    setExpAmount('');
    setExpVatMode(recallChoice('petty_vat') === 'none' ? 'none' : 'incl');
    setExpNotes('');
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'expense' });
  };

  const openNewDirectExpense = () => {
    const defaultCat = getDirectExpenseCategoryOptions(lang)[0] ?? '';
    setExpDate(todayLocal());
    setExpDesc('');
    setExpCat(defaultCat);
    setExpPayee('');
    setExpReceipt('');
    setExpAmount('');
    setExpVatMode(getDefaultVatModeForCategory(defaultCat));
    setExpNotes('');
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'direct' });
  };

  const openEditDirectExpense = (e: DirectExpense) => {
    const amounts = getExpenseAmounts(e, vatRate);
    const mode: ExpenseVatMode = e.vatMode ?? 'excl';
    setExpDate(e.date);
    setExpDesc(e.description);
    setExpCat(localizeCategory(e.category, lang));
    setExpPayee(e.payee ?? '');
    setExpReceipt(e.receiptRef);
    setExpAmount(String(mode === 'incl' ? amounts.incl : amounts.excl));
    setExpVatMode(mode);
    setExpNotes(e.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'direct', id: e.id });
  };

  const openDuplicateDirectExpense = (e: DirectExpense) => {
    const amounts = getExpenseAmounts(e, vatRate);
    const mode: ExpenseVatMode = e.vatMode ?? 'excl';
    // Shift date forward by 1 month (clamped to today so it doesn't fail future-date check)
    let nextDate = todayLocal();
    const parts = e.date.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
      const d = new Date(parts[0], parts[1], Math.min(parts[2], 28));
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      nextDate = iso <= todayLocal() ? iso : todayLocal();
    }
    setExpDate(nextDate);
    setExpDesc(e.description);
    setExpCat(localizeCategory(e.category, lang));
    setExpPayee(e.payee ?? '');
    setExpReceipt('');
    setExpAmount(String(mode === 'incl' ? amounts.incl : amounts.excl));
    setExpVatMode(mode);
    setExpNotes(e.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'direct' });
  };

  const openEditExpense = (e: PettyCashExpense) => {
    const amounts = getExpenseAmounts(e, vatRate);
    const mode: ExpenseVatMode = e.vatMode ?? 'excl';
    setExpCustodyId(e.custodyId);
    setExpDate(e.date);
    setExpDesc(e.description);
    setExpCat(localizeCategory(e.category, lang));
    setExpReceipt(e.receiptRef);
    setExpAmount(String(mode === 'incl' ? amounts.incl : amounts.excl));
    setExpVatMode(mode);
    setExpNotes(e.notes);
    setSavedNotice(null);
    setFormError(null);
    setEntry({ kind: 'expense', id: e.id });
  };

  const askSettle = async (c: PettyCashCustody, mode: 'Settled' | 'Carried Forward') => {
    const spent = custodySpent(c.id);
    const remaining = round2(Math.max(0, c.issuedAmountInclVat - spent));
    const owed = round2(Math.max(0, spent - c.issuedAmountInclVat));
    // The settlement is dated (entries are often recorded after the fact): not before the last receipt
    const lastExpense = state.pettyCashExpenses
      .filter((e) => e.custodyId === c.id)
      .reduce((m, e) => (e.date > m ? e.date : m), c.date);
    let chosenDate = todayLocal();
    const summary =
      mode === 'Settled'
        ? L(
            `المصروف ${formatCurrency(spent, currency)} من ${formatCurrency(c.issuedAmountInclVat, currency)}. ${remaining > 0 ? `يُعاد للخزينة ${formatCurrency(remaining, currency)}.` : owed > 0 ? `يُدفع للمشرف ${formatCurrency(owed, currency)}.` : ''}`,
            `Spent ${formatCurrency(spent, currency)} of ${formatCurrency(c.issuedAmountInclVat, currency)}. ${remaining > 0 ? `${formatCurrency(remaining, currency)} returns to treasury.` : owed > 0 ? `${formatCurrency(owed, currency)} reimbursed to supervisor.` : ''}`
          )
        : L(
            `سيُرحّل المتبقي ${formatCurrency(remaining, currency)} على ذمة المشرف.`,
            `${formatCurrency(remaining, currency)} will be carried forward on the supervisor.`
          );
    const ok = await confirm({
      title:
        mode === 'Settled'
          ? L(`إغلاق العهدة ${c.custodyRef}؟`, `Settle custody ${c.custodyRef}?`)
          : L(`ترحيل رصيد العهدة ${c.custodyRef}؟`, `Carry forward ${c.custodyRef}?`),
      message: (
        <div className="space-y-3">
          <p>{summary}</p>
          <label className="block">
            <span className={LABEL_CLS}>{mode === 'Settled' ? L('تاريخ التصفية', 'Settlement date') : L('تاريخ الترحيل', 'Carry-forward date')}</span>
            <input
              type="date"
              defaultValue={chosenDate}
              min={lastExpense}
              max={todayLocal()}
              onChange={(e) => {
                chosenDate = e.target.value;
              }}
              className={`${INPUT_CLS} font-mono-num`}
            />
          </label>
        </div>
      ),
      confirmLabel: mode === 'Settled' ? t(lang, 'settleCustody') : t(lang, 'carryForwardCustody'),
    });
    if (!ok) return;
    const err = dateProblem(state, chosenDate, lang, {
      date: lastExpense,
      labelAr: 'تاريخ آخر مصروف على العهدة',
      labelEn: 'the last expense on this custody',
    });
    if (err) {
      toast(err, { type: 'error' });
      return;
    }
    onSettleCustody(c.id, mode, chosenDate);
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.intent === 'petty_cash_manage') {
      setHighlightedCustodyId(initialAction.custodyId ?? null);
      if (initialAction.custodyId) onSubViewChange('details');
    } else if (initialAction.intent === 'manage_supervisors') {
      setSupervisorsDrawerOpen(true);
    } else if (initialAction.intent === 'issue_custody') {
      openNewCustody();
    }
    onConsumeAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction?.nonce]);

  const capPct = summary.maxPhaseInclVat > 0 ? Math.round((summary.totalExposureAgainstPhase / summary.maxPhaseInclVat) * 100) : 0;
  const close = () => {
    setEntry(null);
    setSavedNotice(null);
  };

  // =====================================================================
  // ENTRY: custody
  // =====================================================================
  if (entry?.kind === 'custody') {
    const isEdit = !!entry.id;
    const editing = isEdit ? state.pettyCashCustodies.find((c) => c.id === entry.id) : undefined;
    const amt = Number(issuedAmount) || 0;
    const supervisorActive = activeCustodies.filter((c) => c.supervisorName === supervisorName && c.id !== entry.id);
    const supervisorBalance = round2(
      supervisorActive.reduce((s, c) => s + Math.max(0, c.issuedAmountInclVat - custodySpent(c.id)), 0)
    );

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      if (amt <= 0) return setFormError(L('أدخل مبلغ العهدة.', 'Enter the custody amount.'));
      const dErr = dateProblem(state, custodyDate, lang);
      if (dErr) return setFormError(dErr);
      if (!supervisorName.trim()) return setFormError(L('أدخل اسم المشرف.', 'Enter the supervisor.'));
      const ref = custodyRef.trim() || nextCustodyRef();
      if (state.pettyCashCustodies.some((c) => c.custodyRef === ref && c.id !== entry.id)) {
        return setFormError(L('رقم العهدة مستخدم من قبل.', 'This custody number is already used.'));
      }
      if (isEdit && editing) {
        const spent = custodySpent(editing.id);
        if (amt + 0.005 < spent) {
          return setFormError(
            L(`المصروف على العهدة (${formatCurrency(spent, currency)}) أكبر من المبلغ الجديد.`, `Expenses (${formatCurrency(spent, currency)}) exceed the new amount.`)
          );
        }
        onUpdateCustody({ ...editing, custodyRef: ref, date: custodyDate, supervisorName: supervisorName.trim(), issuedAmountInclVat: round2(amt), notes: custodyNotes.trim() });
        toast(L('تم حفظ تعديل العهدة.', 'Custody updated.'));
        close();
        return;
      }
      onIssueCustody({
        id: `cust-${Date.now()}`,
        custodyRef: ref,
        date: custodyDate,
        supervisorName: supervisorName.trim(),
        issuedAmountInclVat: round2(amt),
        status: 'Active',
        settledAmountInclVat: 0,
        carriedForwardAmountInclVat: 0,
        notes: custodyNotes.trim(),
      });
      setSavedNotice(
        L(`تم إصدار العهدة ${ref} بقيمة ${formatCurrency(amt, currency)} للمشرف ${supervisorName.trim()}.`, `Issued ${ref} (${formatCurrency(amt, currency)}) to ${supervisorName.trim()}.`)
      );
      setCustodyRef(nextCustodyRef().replace(/\d+$/, (m) => String(Number(m) + 1).padStart(m.length, '0')));
      setIssuedAmount('');
      setCustodyNotes('');
    };

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل عهدة', 'Edit custody') : t(lang, 'issueCustody')}
        subtitle={custodyRef}
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={(() => {
          const pv = computeCustodyImpactPreview(
            isEdit ? { ...state, pettyCashCustodies: state.pettyCashCustodies.filter((c) => c.id !== entry.id) } : state,
            lang,
            { issuedAmountInclVat: amt, supervisorName }
          );
          const capRow = pv?.metrics.find((m) => m.label === L('استهلاك السقف', 'Cap Usage'));
          const typed = amt > 0 && !isEdit;
          return (
            <PositionCard
              lang={lang}
              title={supervisorName || L('المشرف', 'Supervisor')}
              rows={[
                {
                  label: L('عهد مفتوحة', 'Open custodies'),
                  now: String(supervisorActive.length),
                  after: typed ? String(supervisorActive.length + 1) : undefined,
                },
                {
                  label: L('النقد لدى المشرف', 'Cash held'),
                  now: formatNumber(supervisorBalance),
                  after: typed ? formatNumber(supervisorBalance + amt) : undefined,
                },
                ...(capRow ? [{ label: L('من سقف العهد', 'Of petty-cash cap'), now: capRow.before, after: capRow.after, tone: (capRow.tone === 'red' ? 'red' : 'default') as 'red' | 'default' }] : []),
              ]}
              warnings={pv?.warningMessage ? [pv.warningMessage] : []}
              onDetails={() => {
                close();
                onSubViewChange('details');
              }}
            />
          );
        })()}
      >
        <form onSubmit={submit} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'issuedAmount')}</label>
              <NumberInput
                inputMode="decimal"
                step="any"
                min="0"
                autoFocus
                value={issuedAmount}
                onChange={(e) => setIssuedAmount(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold text-slate-600">
                  {t(lang, 'siteSupervisor')}
                </label>
                <button
                  type="button"
                  onClick={() => setSupervisorsDrawerOpen(true)}
                  className="text-[11px] font-semibold text-teal-700 hover:text-teal-900"
                >
                  + {L('المشرفون', 'Manage / Add')}
                </button>
              </div>
              {activeSupervisors.length > 0 ? (
                <select
                  value={supervisorName}
                  onChange={(e) => setSupervisorName(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">{L('— اختر المشرف —', '— Select supervisor —')}</option>
                  {activeSupervisors.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                      {s.roleTitle ? ` (${s.roleTitle})` : ''}
                    </option>
                  ))}
                  {isEdit &&
                    supervisorName &&
                    !activeSupervisors.some((s) => s.name === supervisorName) && (
                      <option value={supervisorName}>{supervisorName}</option>
                    )}
                </select>
              ) : (
                <input
                  type="text"
                  value={supervisorName}
                  onChange={(e) => setSupervisorName(e.target.value)}
                  placeholder={L('اسم المشرف', 'Type or add supervisor')}
                  className={INPUT_CLS}
                />
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'date')}</label>
              <input type="date" value={custodyDate} onChange={(e) => setCustodyDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'custodyRef')}</label>
              <input type="text" value={custodyRef} onChange={(e) => setCustodyRef(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
          </div>
          <div>
            <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
            <input type="text" value={custodyNotes} onChange={(e) => setCustodyNotes(e.target.value)} className={INPUT_CLS} />
          </div>
          <FieldError message={formError} />
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button type="button" onClick={close} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {t(lang, 'cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {isEdit ? L('حفظ التعديل', 'Save changes') : t(lang, 'saveEntryBtn')}
            </button>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  // =====================================================================
  // ENTRY: expense
  // =====================================================================
  if (entry?.kind === 'expense') {
    const isEdit = !!entry.id;
    const editing = isEdit ? state.pettyCashExpenses.find((e) => e.id === entry.id) : undefined;
    const fields = buildExpenseAmountFields(Number(expAmount) || 0, expVatMode, vatRate);
    const amounts = getExpenseAmounts(fields, vatRate);
    const baseState: ProjectState = isEdit
      ? { ...state, pettyCashExpenses: state.pettyCashExpenses.filter((e) => e.id !== entry.id) }
      : state;
    const selectable = state.pettyCashCustodies.filter(
      (c) =>
        (c.status === 'Active' && !clearedSupervisorNames.has(c.supervisorName.trim())) ||
        c.id === editing?.custodyId
    );
    const cust = state.pettyCashCustodies.find((c) => c.id === expCustodyId);
    const custPrior = baseState.pettyCashExpenses.filter((e) => e.custodyId === expCustodyId);
    const custSpentPrior = round2(custPrior.reduce((s, e) => s + expenseInclVat(e, vatRate), 0));
    const custRemaining = cust ? round2(cust.issuedAmountInclVat - custSpentPrior) : 0;

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      if (!expCustodyId) return setFormError(L('اختر العهدة.', 'Choose a custody.'));
      const expCust = state.pettyCashCustodies.find((c) => c.id === expCustodyId);
      const dErr = dateProblem(state, expDate, lang, expCust ? { date: expCust.date, labelAr: 'تاريخ إصدار العهدة', labelEn: 'the custody issue date' } : undefined);
      if (dErr) return setFormError(dErr);
      if (!expDesc.trim()) return setFormError(L('اكتب بيان المصروف.', 'Enter a description.'));
      if (amounts.incl <= 0) return setFormError(L('أدخل المبلغ.', 'Enter the amount.'));
      if (!expCat.trim()) {
        return setFormError(
          L('اختر تصنيف المصروف.', 'Choose a category.')
        );
      }
      const record: PettyCashExpense = {
        id: editing?.id ?? `exp-${Date.now()}`,
        custodyId: expCustodyId,
        date: expDate,
        description: expDesc.trim(),
        category: expCat.trim(),
        receiptRef: expReceipt.trim(),
        notes: expNotes.trim(),
        ...fields,
      };
      if (isEdit) {
        onUpdateExpense(record);
        toast(L('تم حفظ تعديل المصروف.', 'Expense updated.'));
        close();
        return;
      }
      onAddExpense(record);
      rememberChoice('petty_custody', expCustodyId);
      rememberChoice('petty_vat', expVatMode);
      setSavedNotice(
        L(`تم تسجيل "${record.description}" بمبلغ ${formatCurrency(amounts.incl, currency)}.`, `Recorded "${record.description}" (${formatCurrency(amounts.incl, currency)}).`)
      );
      setExpDesc('');
      setExpReceipt('');
      setExpAmount('');
      setExpNotes('');
    };

    // Every amount is typed as paid (incl. VAT), or as a receipt that carries no VAT.
    // Older receipts entered "before VAT" keep their mode when edited.
    const vatOptions: Array<{ id: ExpenseVatMode; ar: string; en: string }> = [
      { id: 'incl', ar: 'شامل الضريبة', en: 'Amount incl. VAT' },
      ...(expVatMode === 'excl' ? [{ id: 'excl' as ExpenseVatMode, ar: 'قبل الضريبة (+15%)', en: 'Before VAT (+15%)' }] : []),
      { id: 'none', ar: 'غير خاضعة للضريبة', en: 'No VAT (non-taxable receipt)' },
    ];

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل مصروف', 'Edit expense') : t(lang, 'recordExpense')}
        subtitle={cust ? `${cust.custodyRef} · ${cust.supervisorName}` : undefined}
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={
          cust ? (() => {
            const pv = computeExpenseImpactPreview(baseState, lang, {
              custodyId: expCustodyId,
              amountExclVat: amounts.excl,
              amountInclVat: amounts.incl,
            });
            const typed = amounts.incl > 0;
            const remainingAfter = round2(custRemaining - amounts.incl);
            const warnings: string[] = [];
            if (typed && remainingAfter < -0.01) {
              warnings.push(
                L(
                  `يتجاوز رصيد العهدة بـ ${formatNumber(-remainingAfter)}؛ يُسجَّل الفرق مستحقاً للمشرف.`,
                  `Exceeds the custody balance by ${formatNumber(-remainingAfter)}; the difference is owed to the supervisor.`
                )
              );
            }
            // The preview repeats the over-balance warning; keep its other warnings only
            if (pv?.warningMessage && !(typed && remainingAfter < -0.01)) warnings.push(pv.warningMessage);
            return (
              <PositionCard
                lang={lang}
                title={`${cust.custodyRef} · ${cust.supervisorName}`}
                rows={[
                  { label: L('مبلغ العهدة', 'Issued'), now: formatNumber(cust.issuedAmountInclVat) },
                  {
                    label: L('عدد المصروفات', 'Expenses'),
                    now: String(custPrior.length),
                    after: typed && !isEdit ? String(custPrior.length + 1) : undefined,
                  },
                  {
                    label: L('المصروف', 'Spent'),
                    now: formatNumber(custSpentPrior),
                    after: typed ? formatNumber(custSpentPrior + amounts.incl) : undefined,
                  },
                  {
                    label: L('المتبقي', 'Remaining'),
                    now: formatNumber(custRemaining),
                    after: typed ? formatNumber(remainingAfter) : undefined,
                    tone: (typed ? remainingAfter : custRemaining) < 0 ? 'red' : 'emerald',
                  },
                ]}
                warnings={warnings}
                onDetails={() => {
                  setCustodyFilter(cust.id);
                  close();
                  onSubViewChange('details');
                }}
              />
            );
          })() : undefined
        }
      >
        {selectable.length === 0 ? (
          <div className="p-6 space-y-3 text-sm text-slate-700">
            <p>{L('لا توجد عهدة مفتوحة. أصدر عهدة أولاً ثم سجّل المصروفات عليها.', 'No open custody. Issue one first.')}</p>
            <button type="button" onClick={() => gate('issue_custody', openNewCustody)} className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg">
              {t(lang, 'issueCustody')}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="p-6 space-y-5" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>{t(lang, 'custodyRef')}</label>
                <select value={expCustodyId} onChange={(e) => setExpCustodyId(e.target.value)} className={INPUT_CLS}>
                  {selectable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.custodyRef} — {c.supervisorName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>{t(lang, 'date')}</label>
                <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
              </div>
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'expenseDescription')}</label>
              <input
                type="text"
                autoFocus
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder={L('مثال: شراء أكياس إسمنت', 'e.g. Cement bags')}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className={LABEL_CLS}>{L('المبلغ', 'Amount')}</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <NumberInput
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  onWheel={(e) => (e.target as HTMLInputElement).blur()}
                  placeholder="0"
                  className={`${INPUT_CLS} sm:max-w-[180px] font-mono-num`}
                />
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg" role="radiogroup">
                  {vatOptions.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={expVatMode === o.id}
                      onClick={() => setExpVatMode(o.id)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                        expVatMode === o.id ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang === 'ar' ? o.ar : o.en}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 font-mono-num">
                {L('الصافي', 'Net')} {formatCurrency(amounts.excl, currency)} · {L('الضريبة', 'VAT')} {formatCurrency(amounts.vat, currency)} ·{' '}
                <strong className="text-slate-800">
                  {L('الإجمالي', 'Total')} {formatCurrency(amounts.incl, currency)}
                </strong>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>{t(lang, 'expenseCategory')}</label>
                <input type="text" list="mizan-exp-cats" value={expCat} onChange={(e) => setExpCat(e.target.value)} placeholder={L('اختر أو اكتب', 'Pick or type')} className={INPUT_CLS} />

                <datalist id="mizan-exp-cats">
                  {usedCategories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className={LABEL_CLS}>{t(lang, 'receiptRef')}</label>
                <input type="text" value={expReceipt} onChange={(e) => setExpReceipt(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
              <input type="text" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} className={INPUT_CLS} />
            </div>

            <FieldError message={formError} />

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button type="button" onClick={close} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
                {t(lang, 'cancel')}
              </button>
              <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
                {isEdit ? L('حفظ التعديل', 'Save changes') : t(lang, 'saveEntryBtn')}
              </button>
            </div>
          </form>
        )}
      </FocusedEntryView>
    );
  }

  // =====================================================================
  // ENTRY: direct administrative / overhead expense (no custody required)
  // =====================================================================
  if (entry?.kind === 'direct') {
    const isEdit = !!entry.id;
    const editing = isEdit ? (state.directExpenses ?? []).find((e) => e.id === entry.id) : undefined;
    const fields = buildExpenseAmountFields(Number(expAmount) || 0, expVatMode, vatRate);
    const amounts = getExpenseAmounts(fields, vatRate);

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const dErr = dateProblem(state, expDate, lang);
      if (dErr) return setFormError(dErr);
      if (!expDesc.trim()) return setFormError(L('اكتب بيان المصروف.', 'Enter a description.'));
      if (amounts.incl <= 0) return setFormError(L('أدخل المبلغ.', 'Enter the amount.'));
      if (!expCat.trim()) return setFormError(L('اختر تصنيف المصروف.', 'Choose a category.'));

      const record: DirectExpense = {
        id: editing?.id ?? `dir-${Date.now()}`,
        serialNo: editing?.serialNo,
        date: expDate,
        description: expDesc.trim(),
        category: expCat.trim(),
        payee: expPayee.trim() || undefined,
        receiptRef: expReceipt.trim(),
        notes: expNotes.trim(),
        ...fields,
      };
      if (isEdit) {
        onUpdateDirectExpense?.(record);
        toast(L('تم حفظ تعديل المصروف المباشر.', 'Direct expense updated.'));
        close();
        return;
      }
      onAddDirectExpense?.(record);
      setSavedNotice(
        L(
          `تم تسجيل "${record.description}" كمصروف إداري بمبلغ ${formatCurrency(amounts.incl, currency)}.`,
          `Recorded direct expense "${record.description}" (${formatCurrency(amounts.incl, currency)}).`
        )
      );
      setExpDesc('');
      setExpReceipt('');
      setExpAmount('');
      setExpNotes('');
    };

    const vatOptions: Array<{ id: ExpenseVatMode; ar: string; en: string }> = [
      { id: 'none', ar: 'غير خاضع للضريبة', en: 'No VAT (salaries / gov fees)' },
      { id: 'incl', ar: 'شامل الضريبة', en: 'Incl. 15% VAT (rent / bills)' },
      ...(expVatMode === 'excl' ? [{ id: 'excl' as ExpenseVatMode, ar: 'قبل الضريبة (+15%)', en: 'Before VAT (+15%)' }] : []),
    ];

    return (
      <FocusedEntryView
        lang={lang}
        isEdit={isEdit}
        title={isEdit ? L('تعديل مصروف إداري', 'Edit direct / admin expense') : L('تسجيل مصروف إداري', 'Record direct / admin expense')}
        subtitle={L('يُخصم مباشرة من خزينة المشروع دون الحاجة لعهدة مشرف', 'Paid directly from project cash without a supervisor custody')}
        onBack={close}
        savedNotice={savedNotice}
        onDismissSavedNotice={() => setSavedNotice(null)}
        preview={
          <PositionCard
            lang={lang}
            title={L('المصروفات الإدارية', 'Direct & Admin Expenses')}
            rows={[
              {
                label: L('عدد السندات', 'Entries'),
                now: String(directSummary.count),
                after: !isEdit && amounts.incl > 0 ? String(directSummary.count + 1) : undefined,
              },
              {
                label: L('إجمالي قبل الضريبة', 'Total excl. VAT'),
                now: formatNumber(directSummary.totalExclVat),
                after: !isEdit && amounts.excl > 0 ? formatNumber(directSummary.totalExclVat + amounts.excl) : undefined,
              },
              {
                label: L('إجمالي النقد المنصرف', 'Total cash out'),
                now: formatNumber(directSummary.totalInclVat),
                after: !isEdit && amounts.incl > 0 ? formatNumber(directSummary.totalInclVat + amounts.incl) : undefined,
              },
            ]}
          />
        }
      >
        <form onSubmit={submit} className="p-6 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'expenseCategory')}</label>
              <input
                type="text"
                list="mizan-dir-cats"
                value={expCat}
                onChange={(e) => {
                  const v = e.target.value;
                  setExpCat(v);
                  if (!isEdit) setExpVatMode(getDefaultVatModeForCategory(v));
                }}
                placeholder={L('رواتب المهندسين، رواتب المكتب، إيجارات، رسوم حكومية', 'Salaries, rent, gov fees')}
                className={INPUT_CLS}
              />
              <datalist id="mizan-dir-cats">
                {directCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'date')}</label>
              <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{t(lang, 'expenseDescription')}</label>
              <input
                type="text"
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder={L('مثال: رواتب المهندسين لشهر مارس 2026', 'e.g. Engineers salaries — March 2026')}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('المستفيد / الجهة', 'Payee / Entity')}</label>
              <input
                type="text"
                value={expPayee}
                onChange={(e) => setExpPayee(e.target.value)}
                placeholder={L('مثال: كشف رواتب / التأمينات / شركة الكهرباء', 'e.g. Payroll / GOSI / SEC')}
                className={INPUT_CLS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLS}>{L('المبلغ', 'Amount')}</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <NumberInput
                inputMode="decimal"
                step="any"
                min="0"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                placeholder="0"
                className={`${INPUT_CLS} sm:max-w-[180px] font-mono-num`}
              />
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg" role="radiogroup">
                {vatOptions.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={expVatMode === o.id}
                    onClick={() => setExpVatMode(o.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                      expVatMode === o.id ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lang === 'ar' ? o.ar : o.en}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 font-mono-num">
              {L('الصافي', 'Net')} {formatCurrency(amounts.excl, currency)} · {L('الضريبة', 'VAT')} {formatCurrency(amounts.vat, currency)} ·{' '}
              <strong className="text-slate-800">
                {L('الإجمالي', 'Total')} {formatCurrency(amounts.incl, currency)}
              </strong>
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('رقم السند / الفاتورة', 'Voucher / Invoice Ref')}</label>
              <input type="text" value={expReceipt} onChange={(e) => setExpReceipt(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
            </div>
            <div>
              <label className={LABEL_CLS}>{t(lang, 'notes')}</label>
              <input type="text" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} className={INPUT_CLS} />
            </div>
          </div>

          <FieldError message={formError} />

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button type="button" onClick={close} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {t(lang, 'cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {isEdit ? L('حفظ التعديل', 'Save changes') : t(lang, 'saveEntryBtn')}
            </button>
          </div>
        </form>
      </FocusedEntryView>
    );
  }

  // Workflow order: issue a custody, spend from it, then company-paid expenses; the supervisor list last
  const headerActions = (
    <>
      <HeaderAction icon={Plus} onClick={() => gate('issue_custody', openNewCustody)} label={t(lang, 'issueCustody')} />
      <HeaderAction
        icon={Plus}
        tone="primary"
        onClick={() => gate('add_expense', () => openNewExpense())}
        label={t(lang, 'recordExpense')}
      />
      {onAddDirectExpense && (
        <HeaderAction icon={Building2} onClick={openNewDirectExpense} label={L('مصروف إداري', 'Admin expense')} />
      )}
      <HeaderAction
        icon={Users}
        onClick={() => setSupervisorsDrawerOpen(true)}
        label={`${L('المشرفون', 'Supervisors')} (${activeSupervisors.length})`}
      />
    </>
  );

  const statusBadge = (c: PettyCashCustody) => {
    const style =
      c.status === 'Active'
        ? 'bg-teal-50 text-teal-800 border-teal-200'
        : c.status === 'Settled'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-amber-50 text-amber-800 border-amber-200';
    const label = c.status === 'Active' ? t(lang, 'statusActive') : c.status === 'Settled' ? t(lang, 'statusSettled') : t(lang, 'statusCarriedForward');
    return <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border rounded-md ${style}`}>{label}</span>;
  };

  // =====================================================================
  // DETAILS
  // =====================================================================
  if (subView === 'details') {
    const q = searchQuery.trim().toLowerCase();
    type UnifiedExpenseRow =
      | { kind: 'custody'; item: PettyCashExpense }
      | { kind: 'direct'; item: DirectExpense };
    const allUnified: UnifiedExpenseRow[] = [
      ...state.pettyCashExpenses.map((item) => ({ kind: 'custody' as const, item })),
      ...(state.directExpenses ?? []).map((item) => ({ kind: 'direct' as const, item })),
    ];
    const filtered = allUnified
      .filter((row) => {
        if (expenseSourceFilter === 'custody' && row.kind !== 'custody') return false;
        if (expenseSourceFilter === 'direct' && row.kind !== 'direct') return false;
        if (custodyFilter) {
          if (row.kind !== 'custody' || row.item.custodyId !== custodyFilter) return false;
        }
        if (!inDateRange(row.item.date, dateFrom, dateTo)) return false;
        const localizedCat = localizeCategory(row.item.category, lang);
        const payeeStr = row.kind === 'direct' ? row.item.payee ?? '' : '';
        if (
          q &&
          !`${row.item.description} ${row.item.category} ${localizedCat} ${payeeStr} ${row.item.receiptRef} ${row.item.notes}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.item.date.localeCompare(a.item.date));
    const fIncl = round2(filtered.reduce((s, r) => s + expenseInclVat(r.item, vatRate), 0));
    const fVat = round2(filtered.reduce((s, r) => s + getExpenseAmounts(r.item, vatRate).vat, 0));

    const handleExport = async () => {
      const { exportCustomReport } = await loadExcel();
      exportCustomReport(4, state, { specificDate: '', dateFrom, dateTo, boqItemId: '', supplierName: '', subcontractorName: '' }, lang);
      onExportReport?.();
    };

    return (
      <div className="space-y-5">
        <PrintHeader
          title={`${t(lang, 'pettyCashTitle')} — ${lang === 'ar' ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn}`}
          subtitle={`${state.projectInfo.quotationRef}${dateFrom || dateTo ? ` · ${dateFrom || '…'} → ${dateTo || '…'}` : ''}`}
        />
        <DetailsViewHeader
          lang={lang}
          title={L('سجل العهد والمصروفات', 'Custody & expense records')}
          onBack={() => onSubViewChange('home')}
          actions={
            <>
              {headerActions}
              <ExportPrintButtons lang={lang} onExport={handleExport} />
            </>
          }
        />

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-slate-900">
            {L('العهد الممنوحة', 'Custody advances')} ({state.pettyCashCustodies.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className={`${TH} text-start`}>{t(lang, 'custodyRef')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'date')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'siteSupervisor')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'issuedAmount')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'spentAmount')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'remainingCustody')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'custodyStatus')}</th>
                  <th className={`${TH} text-end no-print sticky end-0 bg-slate-50`}>{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.pettyCashCustodies.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  state.pettyCashCustodies.map((c) => {
                    const pos = getCustodyPosition(state, c);
                    const spent = pos.spent;
                    const remaining = pos.cashHeld;
                    return (
                      <tr key={c.id} className={c.id === highlightedCustodyId ? 'bg-amber-50/70 ring-1 ring-inset ring-amber-300' : 'hover:bg-slate-50/70'}>
                        <td className={`${TD} font-mono-num font-semibold whitespace-nowrap`}>{c.custodyRef}</td>
                        <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{c.date}</td>
                        <td className={`${TD} text-slate-800 min-w-[140px]`}>{c.supervisorName}</td>
                        <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{formatCurrency(c.issuedAmountInclVat, currency)}</td>
                        <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>{formatCurrency(spent, currency)}</td>
                        <td className={`${TD} text-end font-mono-num font-bold whitespace-nowrap`}>
                          {formatCurrency(remaining, currency)}
                          {pos.owedToSupervisor > 0.01 && (
                            <div className="text-[11px] font-semibold text-amber-700">{L('مستحق للمشرف', 'Owed to supervisor')} {formatCurrency(pos.owedToSupervisor, currency)}</div>
                          )}
                          {c.status === 'Settled' && (c.returnedAmountInclVat ?? 0) > 0.01 && (
                            <div className="text-[11px] font-normal text-slate-500">{L('أُعيد للخزينة', 'Returned')} {formatCurrency(c.returnedAmountInclVat ?? 0, currency)}</div>
                          )}
                          {c.status === 'Settled' && (c.reimbursedAmountInclVat ?? 0) > 0.01 && (
                            <div className="text-[11px] font-normal text-slate-500">{L('دُفع للمشرف', 'Reimbursed')} {formatCurrency(c.reimbursedAmountInclVat ?? 0, currency)}</div>
                          )}
                        </td>
                        <td className={`${TD} whitespace-nowrap`}>{statusBadge(c)}</td>
                        <td className={`${TD} text-end whitespace-nowrap no-print sticky end-0 bg-white`}>
                          <RowActions lang={lang} onEdit={c.status === 'Active' ? () => openEditCustody(c) : undefined}>
                            <button
                              type="button"
                              onClick={() => setBriefData(buildCustodyBrief(state, c, lang))}
                              className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                              title={L('بطاقة مختصرة', 'Quick Brief')}
                              aria-label={L('بطاقة مختصرة', 'Quick Brief')}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {c.status === 'Active' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => askSettle(c, 'Settled')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {t(lang, 'settleCustody')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => askSettle(c, 'Carried Forward')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                  {t(lang, 'carryForwardCustody')}
                                </button>
                              </>
                            ) : onPrintSettlement ? (
                              <button
                                type="button"
                                onClick={() => onPrintSettlement(c.id)}
                                className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
                                title={c.settlementDate}
                              >
                                <Printer className="w-3.5 h-3.5" />
                                {c.status === 'Settled' ? L('محضر التصفية', 'Settlement') : L('محضر الترحيل', 'Carry-forward')}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400 font-mono-num">{c.settlementDate || '—'}</span>
                            )}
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

        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder={L('بحث في البيان أو التصنيف أو المستفيد أو الإيصال', 'Search description, category, payee, receipt')} />
            <select
              value={expenseSourceFilter}
              onChange={(e) => {
                const v = e.target.value as 'all' | 'custody' | 'direct';
                setExpenseSourceFilter(v);
                if (v === 'direct') setCustodyFilter('');
              }}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">{L('كل المصروفات', 'All expenses (custody & direct)')}</option>
              <option value="custody">{L('مصروفات العهد فقط', 'Custody expenses only')}</option>
              <option value="direct">{L('المصروفات الإدارية فقط', 'Direct / admin expenses only')}</option>
            </select>
            {expenseSourceFilter !== 'direct' && (
              <select value={custodyFilter} onChange={(e) => setCustodyFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="">{L('كل العهد', 'All custodies')}</option>
                {state.pettyCashCustodies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.custodyRef}
                  </option>
                ))}
              </select>
            )}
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

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="t-sub">
              {L('سجل المصروفات', 'Expenses ledger')} ({filtered.length})
            </span>
            <span className="text-xs text-slate-600">
              {L('الإجمالي', 'Total')} <strong className="font-mono-num text-slate-900">{formatCurrency(fIncl, currency)}</strong> ·{' '}
              {L('منها ضريبة', 'of which VAT')} <span className="font-mono-num">{formatCurrency(fVat, currency)}</span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className={`${TH} text-start`}>{t(lang, 'date')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'expenseDescription')}</th>
                  <th className={`${TH} text-start`}>{t(lang, 'expenseCategory')}</th>
                  <th className={`${TH} text-start`}>{L('المصدر / العهدة', 'Source / Custody')}</th>
                  <th className={`${TH} text-end`}>{L('الضريبة', 'VAT')}</th>
                  <th className={`${TH} text-end`}>{t(lang, 'amountInclVat')}</th>
                  <th className={`${TH} text-end no-print sticky end-0 bg-slate-50`}>{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filtered.map((row) => {
                    const exp = row.item;
                    const a = getExpenseAmounts(exp, vatRate);
                    const cust = row.kind === 'custody' ? state.pettyCashCustodies.find((c) => c.id === row.item.custodyId) : undefined;
                    const payee = row.kind === 'direct' ? row.item.payee : undefined;
                    const canEdit = row.kind === 'direct' ? Boolean(onUpdateDirectExpense) : cust?.status === 'Active';
                    const canDelete = row.kind === 'direct' ? Boolean(onDeleteDirectExpense) : cust?.status === 'Active';
                    return (
                      <tr key={`${row.kind}-${exp.id}`} className="hover:bg-slate-50/70">
                        <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{exp.date}</td>
                        <td className={`${TD} min-w-[180px]`}>
                          <div className="font-medium text-slate-900">{exp.description}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                            {payee && <span>{payee}</span>}
                            {exp.receiptRef && <span className="font-mono-num">#{exp.receiptRef}</span>}
                          </div>
                        </td>
                        <td className={`${TD} text-xs text-slate-600 whitespace-nowrap`}>
                          {localizeCategory(exp.category, lang)}
                        </td>
                        <td className={`${TD} text-xs whitespace-nowrap`}>
                          {row.kind === 'direct' ? (
                            <span className="font-semibold text-teal-800">{L('مصروف إداري', 'Direct')}</span>
                          ) : (
                            <span className="font-mono-num text-slate-700">{cust?.custodyRef ?? '—'}</span>
                          )}
                        </td>
                        <td className={`${TD} text-end font-mono-num text-xs text-slate-500 whitespace-nowrap`}>
                          {exp.vatMode === 'none' ? L('بدون', 'None') : formatCurrency(a.vat, currency)}
                        </td>
                        <td className={`${TD} text-end font-mono-num font-semibold whitespace-nowrap`}>{formatCurrency(a.incl, currency)}</td>
                        <td className={`${TD} text-end whitespace-nowrap no-print sticky end-0 bg-white`}>
                          <div className="inline-flex items-center gap-1">
                            {row.kind === 'direct' && onAddDirectExpense && (
                              <button
                                type="button"
                                onClick={() => openDuplicateDirectExpense(row.item)}
                                title={L('تكرار للشهر التالي', 'Duplicate for next month')}
                                className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <RowActions
                              lang={lang}
                              onEdit={
                                canEdit
                                  ? () => (row.kind === 'direct' ? openEditDirectExpense(row.item) : openEditExpense(row.item))
                                  : undefined
                              }
                              onDelete={
                                canDelete
                                  ? async () => {
                                      const ok = await confirm({
                                        title: L('حذف هذا المصروف؟', 'Delete this expense?'),
                                        message: `${exp.description} · ${formatCurrency(a.incl, currency)}`,
                                        confirmLabel: L('حذف', 'Delete'),
                                        danger: true,
                                      });
                                      if (ok) {
                                        if (row.kind === 'direct') onDeleteDirectExpense?.(exp.id);
                                        else onDeleteExpense(exp.id);
                                      }
                                    }
                                  : undefined
                              }
                            />
                          </div>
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
  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'pettyCashTitle')}
        meta={<ProjectMeta quotationRef={state.projectInfo.quotationRef} clientName={state.projectInfo.clientName} />}
        actions={headerActions}
        reports={
        onCreateModuleReport && (
            <ModuleReportsMenu
              lang={lang}
              items={[
                {
                  id: 'petty-report',
                  label: L('تقرير العهد والمصروفات', 'Petty Cash & Expenses Report'),
                  kind: 'report',
                  disabled: !computeReportEligibility(state).moduleReports.petty_cash_report.available,
                  onSelect: () => onCreateModuleReport('petty_cash_report', 'pettyCash'),
                },
              ]}
            />
          )
        }
      />

      <LedgerStatStrip
        items={[
          { label: t(lang, 'activeCustodyBalance'), value: formatCurrency(summary.activeCustodyRemaining, currency), tone: 'teal' },
          { label: t(lang, 'spentAmount'), value: formatCurrency(summary.totalSpentInclVat, currency), subValue: `${t(lang, 'issuedAmount')}: ${formatCurrency(summary.totalIssuedInclVat, currency)}` },
          {
            label: L('المصروفات الإدارية', 'Direct & Admin Expenses'),
            value: formatCurrency(directSummary.totalInclVat, currency),
            subValue: directSummary.count > 0 ? L(`${directSummary.count} سند`, `${directSummary.count} voucher(s)`) : L('من حساب الشركة', 'Paid by the company'),
          },
          {
            label: L('رصيد مرحّل', 'Carried forward'),
            value: formatCurrency(summary.totalCarriedForwardInclVat, currency),
            subValue:
              summary.totalOwedToSupervisorsInclVat > 0.01
                ? `${L('مستحق للمشرفين', 'Owed to supervisors')}: ${formatCurrency(summary.totalOwedToSupervisorsInclVat, currency)}`
                : undefined,
            tone: summary.totalCarriedForwardInclVat > 0 || summary.totalOwedToSupervisorsInclVat > 0.01 ? 'amber' : 'default',
          },
        ]}
        footer={
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700">
                  {L(
                    `سقف العهد (${summary.capPct}% من ميزانية المشروع)`,
                    `Operating Petty Cash Safe Limit (${summary.capPct}% of Project Budget)`
                  )}
                </span>
              </div>
              <span
                className={`font-mono-num font-bold ${
                  summary.isOverPhaseLimit
                    ? 'text-red-700'
                    : capPct >= 80
                    ? 'text-violet-700'
                    : 'text-emerald-700'
                }`}
              >
                {formatCurrency(summary.totalExposureAgainstPhase, currency)}{' '}
                <span className="text-slate-500 font-normal">
                  / {formatCurrency(summary.maxPhaseInclVat, currency)}
                </span>{' '}
                ({capPct}%)
              </span>
            </div>
            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full ${summary.isOverPhaseLimit ? 'bg-red-700' : capPct >= 80 ? 'bg-violet-700' : 'bg-emerald-700'}`}
                style={{ width: `${Math.min(100, capPct)}%` }}
              />
            </div>
            {summary.isOverPhaseLimit && (
              <div className="pt-1 flex items-center gap-2 text-xs text-slate-800 font-semibold">
                <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
                <span>{t(lang, 'policyWarningExceeded')}</span>
              </div>
            )}
          </div>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-slate-900">
          {L('العهد المفتوحة', 'Open custodies')} ({activeCustodies.length})
        </div>
        {activeCustodies.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500">{L('لا توجد عهد مفتوحة حالياً.', 'No open custodies.')}</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activeCustodies.map((c) => {
              const spent = custodySpent(c.id);
              const remaining = round2(Math.max(0, c.issuedAmountInclVat - spent));
              const pct = c.issuedAmountInclVat > 0 ? Math.min(100, (spent / c.issuedAmountInclVat) * 100) : 0;
              return (
                <li key={c.id} className="px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900">
                      <span className="font-mono-num">{c.custodyRef}</span> · {c.supervisorName}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="flex-1 max-w-[220px] h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <span className="block h-full bg-teal-600" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono-num">
                        {L('المتبقي', 'Left')} {formatCurrency(remaining, currency)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBriefData(buildCustodyBrief(state, c, lang))}
                      className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                      title={L('بطاقة مختصرة', 'Quick Brief')}
                      aria-label={L('بطاقة مختصرة', 'Quick Brief')}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewExpense(c.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
                    >
                      {t(lang, 'recordExpense')}
                    </button>
                    <button type="button" onClick={() => askSettle(c, 'Settled')} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg">
                      {t(lang, 'settleCustody')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {onPrintSettlement && closedCustodies.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-bold text-slate-900">
            {L('آخر العهد المصفّاة', 'Recently settled custodies')}
          </div>
          <ul className="divide-y divide-slate-100">
            {closedCustodies.map((c) => (
              <li key={c.id} className="px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <div className="min-w-0 flex-1 text-sm">
                  <span className="font-semibold text-slate-900">{c.supervisorName}</span>
                  <span className="text-xs text-slate-500 font-mono-num"> · {c.custodyRef} · {c.settlementDate || c.date}</span>
                </div>
                <span className="text-xs text-slate-600 font-mono-num">
                  {c.status === 'Settled'
                    ? (c.reimbursedAmountInclVat ?? 0) > 0.01
                      ? `${L('دُفع للمشرف', 'Reimbursed')} ${formatCurrency(c.reimbursedAmountInclVat ?? 0, currency)}`
                      : `${L('أُعيد للخزينة', 'Returned')} ${formatCurrency(c.returnedAmountInclVat ?? 0, currency)}`
                    : `${L('مرحّل', 'Carried')} ${formatCurrency(c.carriedForwardAmountInclVat ?? 0, currency)}`}
                </span>
                <button
                  type="button"
                  onClick={() => onPrintSettlement(c.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {c.status === 'Settled' ? L('طباعة محضر التصفية', 'Print settlement') : L('طباعة محضر الترحيل', 'Print carry-forward')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Company-paid (admin) expenses, after the custody cycle */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">
            {L('المصروفات الإدارية', 'Direct & Admin Expenses')} ({directSummary.count})
          </span>
          {onAddDirectExpense && (
            <button
              type="button"
              onClick={openNewDirectExpense}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
            >
              <Plus className="w-3.5 h-3.5" />
              {L('مصروف إداري جديد', 'Add direct expense')}
            </button>
          )}
        </div>
        {(state.directExpenses ?? []).length === 0 ? (
          <div className="px-5 py-5 text-xs text-slate-500">
            {L(
              'سجّل رواتب المهندسين، رواتب المكتب، الإيجارات والفواتير، والرسوم الحكومية مباشرة من هنا.',
              'Record engineers salaries, office staff payroll, rent/utilities, and government fees directly here.'
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {[...(state.directExpenses ?? [])]
              .sort((a, b) => b.date.localeCompare(a.date))
              .slice(0, 6)
              .map((e) => {
                const a = getExpenseAmounts(e, vatRate);
                return (
                  <li key={e.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">{e.description}</div>
                      <div className="text-xs text-slate-500 flex flex-wrap gap-x-2">
                        <span className="font-mono-num">{e.date}</span>
                        <span>· {localizeCategory(e.category, lang)}</span>
                        {e.payee && <span>· {e.payee}</span>}
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="font-mono-num text-sm font-semibold text-slate-900">{formatCurrency(a.incl, currency)}</div>
                      <div className="text-[11px] text-slate-500">
                        {e.vatMode === 'none' ? L('بدون ضريبة', 'No VAT') : `${L('ضريبة', 'VAT')} ${formatCurrency(a.vat, currency)}`}
                      </div>
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
        {directSummary.count > 6 && (
          <button
            type="button"
            onClick={() => {
              setCustodyFilter('');
              setExpenseSourceFilter('direct');
              onSubViewChange('details');
            }}
            className="w-full px-5 py-3 border-t border-slate-200 text-xs font-semibold text-teal-700 hover:text-teal-900 text-start"
          >
            {L(`عرض الكل (${directSummary.count})`, `View all (${directSummary.count})`)}
          </button>
        )}
      </div>

      <ViewDetailsButton
        lang={lang}
        count={state.pettyCashExpenses.length + state.pettyCashCustodies.length + (state.directExpenses?.length ?? 0)}
        onClick={() => {
          setCustodyFilter('');
          setExpenseSourceFilter('all');
          onSubViewChange('details');
        }}
      />

      <SupervisorsManagerDrawer
        open={supervisorsDrawerOpen}
        state={state}
        lang={lang}
        onClose={() => setSupervisorsDrawerOpen(false)}
        onSaveSupervisor={onSaveSupervisor}
        onClearSupervisor={onClearSupervisor}
      />
      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
    </div>
  );
}
