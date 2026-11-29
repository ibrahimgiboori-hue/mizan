import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  Lock,
  LockOpen,
  Percent,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { ActiveTab, AlertActionTarget, DocumentStudioRequest, Language, ProjectAlertCategory, ProjectInfo, ProjectState } from '../types';
import { buildBoqItemBrief } from '../utils/briefBuilders';
import {
  computeAllBoqMetrics,
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  computePettyCashSummary,
  computeProjectAlerts,
  computeSupplyMetrics,
  formatCurrency,
  round2,
} from '../utils/calculations';
import { computeReportEligibility } from '../utils/reportEligibility';
import { computeProjectCashPosition } from '../utils/settlementLedger';
import { ContractTermsDrawer } from './ContractTermsDrawer';
import { LedgerStatStrip, SectionHeader } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';
import { NextStepBar, useWorkflowGate } from './ui/WorkflowGate';
import { ModuleReportsMenu } from './ui/ModuleReportsMenu';
import { QuickBriefData, QuickBriefModal } from './ui/QuickBriefModal';

interface OverviewModuleProps {
  state: ProjectState;
  lang: Language;
  onExecuteAlertAction: (target: AlertActionTarget) => void;
  onNavigate: (tab: ActiveTab) => void;
  onCreateModuleReport: (kind: 'executive_summary', sourceTab: ActiveTab) => void;
  onOpenStudio: (req: DocumentStudioRequest) => void;
  onOpenBudgetPolicy?: () => void;
  onUpdateProjectInfo?: (info: ProjectInfo) => void;
}

export function OverviewModule({
  state,
  lang,
  onExecuteAlertAction,
  onNavigate,
  onCreateModuleReport,
  onOpenStudio,
  onOpenBudgetPolicy,
  onUpdateProjectInfo,
}: OverviewModuleProps) {
  const { confirm } = useFeedback();
  const gate = useWorkflowGate();
  const currency = state.projectInfo.currency || 'SAR';
  const boqMetrics = computeAllBoqMetrics(state);
  const supplyMetrics = computeSupplyMetrics(state);
  const rentalMetrics = useMemo(() => computeEquipmentRentalMetrics(state), [state]);
  const pettySummary = computePettyCashSummary(state);
  const cash = useMemo(() => computeProjectCashPosition(state), [state]);
  const [termsOpen, setTermsOpen] = useState(false);
  const budgetSummary = useMemo(() => computeBudgetControlSummary(state), [state]);
  const reportEligibility = useMemo(() => computeReportEligibility(state), [state]);

  const [alertCategoryFilter, setAlertCategoryFilter] = useState<'all' | ProjectAlertCategory>('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);
  const ALERTS_PREVIEW = 4;
  const allAlerts = useMemo(() => computeProjectAlerts(state), [state]);
  const filteredAlerts = useMemo(
    () =>
      alertCategoryFilter === 'all'
        ? allAlerts
        : allAlerts.filter((a) => a.category === alertCategoryFilter),
    [allAlerts, alertCategoryFilter]
  );

  const criticalCount = allAlerts.filter((a) => a.severity === 'critical').length;
  const warningCount = allAlerts.filter((a) => a.severity === 'warning').length;

  const totalSellExcl = round2(boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0));
  const totalSellIncl = round2(boqMetrics.reduce((s, m) => s + m.totalSellInclVat, 0));
  const boqDirectCostExcl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
  const boqDirectSpreadExcl = round2(totalSellExcl - boqDirectCostExcl);
  const boqDirectCostPct =
    totalSellExcl > 0 ? Math.min(100, Math.max(0, round2((boqDirectCostExcl / totalSellExcl) * 100))) : 0;
  const forecastCostExcl = budgetSummary.forecastTotalCostExclVat;
  const expectedProfitExcl = budgetSummary.projectedProfitExclVat;
  const profitMarginPct = budgetSummary.projectedProfitPct;
  const forecastCostSharePct = Math.min(100, Math.max(0, budgetSummary.forecastCostPct));

  const weightedProgressPct =
    totalSellExcl > 0
      ? round2(
          (boqMetrics.reduce(
            (sum, m) => sum + (m.totalSellExclVat * m.completionPct) / 100,
            0
          ) /
            totalSellExcl) *
            100
        )
      : 0;

  const totalSuppliedExcl = round2(supplyMetrics.reduce((s, d) => s + d.totalExclVat, 0));
  const totalSuppliedIncl = round2(supplyMetrics.reduce((s, d) => s + d.totalInclVat, 0));
  const totalRentalsIncl = round2(rentalMetrics.reduce((s, r) => s + r.totalInclVat, 0));
  const totalUnpaidIncl = round2(
    supplyMetrics.reduce((s, d) => s + d.remainingBalanceInclVat, 0) +
      rentalMetrics.reduce((s, r) => s + r.remainingBalanceInclVat, 0)
  );

  const minProfitTargetPct = budgetSummary.policy.minProfitPct;
  const maxCostTargetPct = budgetSummary.policy.maxTotalCostPct;
  const overviewMarginTone: 'emerald' | 'violet' | 'red' =
    expectedProfitExcl < 0 || budgetSummary.isProfitBelowTarget
      ? 'red'
      : totalSellExcl > 0 && profitMarginPct < minProfitTargetPct - 0.05 + 5 && budgetSummary.totalOverrunsExclVat > 0
      ? 'violet'
      : 'emerald';
  const overviewCostTone: 'emerald' | 'violet' | 'red' =
    budgetSummary.isTotalCostExceeded
      ? 'red'
      : totalSellExcl > 0 && budgetSummary.actualCostPct >= maxCostTargetPct * 0.85
      ? 'violet'
      : 'emerald';

  const handleToggleProjectStatus = async () => {
    if (!onUpdateProjectInfo) return;
    if (budgetSummary.isProjectClosed) {
      const ok = await confirm({
        title: lang === 'ar' ? 'إعادة فتح المشروع؟' : 'Reopen Project?',
        message:
          lang === 'ar'
            ? 'سيعود المشروع لحالة قيد التنفيذ وتُحجز مخصصات التكاليف المتبقية من جديد.'
            : 'The project will return to active status and unspent cost budgets will be reserved again.',
      });
      if (ok) {
        onUpdateProjectInfo({ ...state.projectInfo, projectStatus: 'active' });
      }
    } else {
      gate('close_project', () => void confirmClose());
    }
  };

  const confirmClose = async () => {
    if (!onUpdateProjectInfo) return;
    {
      const ok = await confirm({
        title: lang === 'ar' ? 'إغلاق المشروع وتحرير الفائض؟' : 'Close Project & Release Savings?',
        message:
          lang === 'ar'
            ? `عند إغلاق المشروع سيُحرّر الفائض غير المصروف من مخصصات التكاليف (${formatCurrency(budgetSummary.reservedUnspentCostExclVat, currency)}) ويُضاف إلى صافي الربح النهائي.`
            : `Closing the project releases unspent cost reserves (${formatCurrency(budgetSummary.reservedUnspentCostExclVat, currency)}) into final realized profit.`,
      });
      if (ok) {
        onUpdateProjectInfo({ ...state.projectInfo, projectStatus: 'completed' });
      }
    }
  };

  const phaseCapPct =
    pettySummary.maxPhaseInclVat > 0
      ? Math.min(
          100,
          round2((pettySummary.totalExposureAgainstPhase / pettySummary.maxPhaseInclVat) * 100)
        )
      : 0;

  const categoryLabel = (cat: ProjectAlertCategory): string => {
    switch (cat) {
      case 'waste':
        return t(lang, 'alertCatWaste');
      case 'progress_delay':
        return t(lang, 'alertCatProgress');
      case 'supply_delay':
        return t(lang, 'alertCatSupply');
      case 'payment_delay':
        return t(lang, 'alertCatPayments');
      case 'boq_risk':
        return t(lang, 'alertCatBoqRisk');
      case 'petty_cash':
        return t(lang, 'alertCatPettyCash');
      case 'budget':
        return lang === 'ar' ? 'الميزانية والنسب' : 'Budget Caps';
    }
  };

  const alertFilterTabs: Array<{ id: 'all' | ProjectAlertCategory; label: string; count: number }> = [
    { id: 'all', label: t(lang, 'alertsAllCategories'), count: allAlerts.length },
    { id: 'budget', label: lang === 'ar' ? 'الميزانية والنسب' : 'Budget Caps', count: allAlerts.filter((a) => a.category === 'budget').length },
    { id: 'waste', label: t(lang, 'alertCatWaste'), count: allAlerts.filter((a) => a.category === 'waste').length },
    { id: 'progress_delay', label: t(lang, 'alertCatProgress'), count: allAlerts.filter((a) => a.category === 'progress_delay').length },
    { id: 'supply_delay', label: t(lang, 'alertCatSupply'), count: allAlerts.filter((a) => a.category === 'supply_delay').length },
    { id: 'payment_delay', label: t(lang, 'alertCatPayments'), count: allAlerts.filter((a) => a.category === 'payment_delay').length },
    { id: 'boq_risk', label: t(lang, 'alertCatBoqRisk'), count: allAlerts.filter((a) => a.category === 'boq_risk').length },
    { id: 'petty_cash', label: t(lang, 'alertCatPettyCash'), count: allAlerts.filter((a) => a.category === 'petty_cash').length },
  ];

  const bucketLabels: Record<string, { ar: string; en: string }> = {
    materials: { ar: 'المواد والتوريدات', en: 'Materials' },
    labor: { ar: 'المصنعية والمقاولين', en: 'Labor' },
    equipment: { ar: 'تأجير المعدات', en: 'Equipment Rentals' },
    pettyCash: { ar: 'العهد التشغيلية', en: 'Petty Cash' },
    other: { ar: 'أخرى / احتياطي', en: 'Other / Buffer' },
  };

  return (
    <div className="space-y-6">
      {/* Architectural Project Dossier Header */}
      <SectionHeader
        title={lang === 'ar' ? state.projectInfo.projectNameAr : state.projectInfo.projectNameEn}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-700">
              {state.projectInfo.quotationRef}
            </span>
            {state.projectInfo.clientName && (
              <>
                <span aria-hidden="true">·</span>
                <span>{state.projectInfo.clientName}</span>
              </>
            )}
            {state.projectInfo.location && (
              <>
                <span aria-hidden="true">·</span>
                <span>{state.projectInfo.location}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{t(lang, 'vatNotice')}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono-num">
              <span>
                {t(lang, 'startDate')}:{' '}
                <strong className="text-slate-800">{state.projectInfo.startDate || '—'}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {boqMetrics.length} {lang === 'ar' ? 'بند' : 'BOQ'}
              </span>
            </div>
            {onOpenBudgetPolicy && (
              <button
                type="button"
                onClick={onOpenBudgetPolicy}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Percent className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'ميزانية المشروع المبدئية' : 'Preliminary Budget'}</span>
              </button>
            )}
            {onUpdateProjectInfo && (
              <button
                type="button"
                onClick={() => setTermsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>{lang === 'ar' ? 'شروط العقد' : 'Contract Terms'}</span>
              </button>
            )}
            <ModuleReportsMenu
              lang={lang}
              items={[
                {
                  id: 'exec-rpt',
                  kind: 'report',
                  label: lang === 'ar' ? 'التقرير التنفيذي للمشروع' : 'Executive Project Report',
                  disabled: !reportEligibility.moduleReports.executive_summary.available,
                  onSelect: () => onCreateModuleReport('executive_summary', 'overview'),
                },
                {
                  id: 'owner-claim',
                  kind: 'letter',
                  label: lang === 'ar' ? 'خطاب مستخلص للمالك' : 'Client Payment Certificate',
                  disabled: !reportEligibility.clientClaim.available,
                  onSelect: () => onOpenStudio({ kind: 'client_claim', sourceTab: 'overview' }),
                },
              ]}
            />
          </div>
        }
      />

      {/* Unified Architectural Financial Ledger Strip + Cost/Margin Proportional Bar */}
      <NextStepBar state={state} lang={lang} />

      <LedgerStatStrip
        items={[
          {
            label: t(lang, 'contractRevenue'),
            value: formatCurrency(totalSellIncl, currency),
            subValue: `${t(lang, 'exclVat')}: ${formatCurrency(totalSellExcl, currency)}`,
          },
          {
            label: budgetSummary.isProjectClosed
              ? lang === 'ar'
                ? 'التكلفة الفعلية النهائية'
                : 'Final Actual Cost'
              : lang === 'ar'
              ? 'إجمالي التكاليف (فعلي + محجوز)'
              : 'Total Cost (Actual + Reserved)',
            value: formatCurrency(forecastCostExcl, currency),
            tone: overviewCostTone,
            subValue: budgetSummary.isProjectClosed
              ? `${lang === 'ar' ? 'قبل الضريبة' : 'Excl. VAT'}`
              : `${lang === 'ar' ? 'فعلي' : 'Actual'}: ${formatCurrency(budgetSummary.actualTotalCostExclVat, currency)} · ${lang === 'ar' ? 'محجوز' : 'Reserved'}: ${formatCurrency(budgetSummary.reservedUnspentCostExclVat, currency)}`,
            trailing: (
              <span
                className={`font-mono-num text-xs font-semibold ${
                  overviewCostTone === 'red'
                    ? 'text-red-700'
                    : overviewCostTone === 'violet'
                    ? 'text-violet-700'
                    : 'text-emerald-700'
                }`}
              >
                {forecastCostSharePct.toFixed(1)}%
              </span>
            ),
          },
          {
            label: budgetSummary.isProjectClosed
              ? lang === 'ar'
                ? 'صافي الربح الفعلي'
                : 'Final Realized Profit'
              : t(lang, 'expectedGrossProfit'),
            value: formatCurrency(expectedProfitExcl, currency),
            subValue:
              budgetSummary.isProjectClosed && budgetSummary.releasedSurplusExclVat > 0
                ? `${lang === 'ar' ? 'شامل فائض تكاليف' : 'Incl. cost savings'}: +${formatCurrency(budgetSummary.releasedSurplusExclVat, currency)}`
                : lang === 'ar'
                ? 'صافي قبل الضريبة'
                : 'Net excl. VAT',
            tone: overviewMarginTone,
            trailing: (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold font-mono-num ${
                  overviewMarginTone === 'red'
                    ? 'text-red-700'
                    : overviewMarginTone === 'violet'
                    ? 'text-violet-700'
                    : 'text-emerald-700'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                {profitMarginPct.toFixed(1)}%
              </span>
            ),
          },
          {
            label: t(lang, 'overallProgress'),
            value: `${weightedProgressPct.toFixed(1)}%`,
            tone: 'teal',
            progressPct: weightedProgressPct,
            subValue: `${t(lang, 'actualSupplySpend')}: ${formatCurrency(totalSuppliedIncl, currency)}`,
          },
        ]}
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center justify-between sm:justify-start gap-4 text-xs text-slate-600 shrink-0">
              <span className="font-semibold text-slate-800">
                {lang === 'ar' ? 'هيكل العقد' : 'Contract Split'}
              </span>
              <span className="font-mono-num">
                {lang === 'ar' ? 'التكاليف' : 'Costs'}:{' '}
                <strong
                  className={
                    overviewCostTone === 'red'
                      ? 'text-red-700'
                      : overviewCostTone === 'violet'
                      ? 'text-violet-700'
                      : 'text-emerald-700'
                  }
                >
                  {forecastCostSharePct.toFixed(1)}%
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {t(lang, 'profitMargin')}:{' '}
                <strong
                  className={
                    overviewMarginTone === 'red'
                      ? 'text-red-700'
                      : overviewMarginTone === 'violet'
                      ? 'text-violet-700'
                      : 'text-emerald-700'
                  }
                >
                  {profitMarginPct.toFixed(1)}%
                </strong>
              </span>
            </div>
            <div className="flex-1 h-2 bg-slate-200 rounded-sm overflow-hidden flex">
              <div
                className="bg-slate-700 h-full transition-all"
                style={{ width: `${forecastCostSharePct}%` }}
                title={`${lang === 'ar' ? 'التكاليف' : 'Costs'} ${forecastCostSharePct}%`}
              />
              {expectedProfitExcl > 0 && (
                <div
                  className="bg-teal-700 h-full transition-all"
                  style={{ width: `${Math.max(0, 100 - forecastCostSharePct)}%` }}
                  title={`${t(lang, 'expectedGrossProfit')} ${profitMarginPct}%`}
                />
              )}
            </div>
          </div>
        }
      />

      {(cash.cashInInclVat > 0 || cash.cashOutInclVat > 0) && (
        <LedgerStatStrip
          items={[
            {
              label: lang === 'ar' ? 'المقبوض' : 'Cash In',
              value: formatCurrency(cash.cashInInclVat, currency),
              subValue: `${lang === 'ar' ? 'متبقي على العميل' : 'Client owes'}: ${formatCurrency(cash.receivableInclVat, currency)}${
                cash.retentionHeldByClientInclVat > 0.01
                  ? ` · ${lang === 'ar' ? 'محتجزات' : 'Retention'}: ${formatCurrency(cash.retentionHeldByClientInclVat, currency)}`
                  : ''
              }`,
              tone: 'teal',
            },
            {
              label: lang === 'ar' ? 'المدفوع' : 'Cash Out',
              value: formatCurrency(cash.cashOutInclVat, currency),
              subValue: `${lang === 'ar' ? 'مستحق علينا' : 'We owe'}: ${formatCurrency(cash.payableInclVat, currency)}`,
            },
            {
              label: lang === 'ar' ? 'صافي السيولة' : 'Net Cash',
              value: formatCurrency(cash.netCashInclVat, currency),
              tone: cash.netCashInclVat < 0 ? 'red' : 'emerald',
            },
          ]}
        />
      )}

      {/* Project Percentage-Based Budget Guardrails Card */}
      {budgetSummary.contractValueExclVat > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-100/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {lang === 'ar'
                  ? 'ميزانية المشروع المبدئية وحدود التنبيه'
                  : 'Preliminary Project Budget & Alert Guardrails'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {lang === 'ar'
                  ? `الهامش المستهدف: ${round2(budgetSummary.policy.minProfitPct)}% (${formatCurrency(budgetSummary.minProfitAmountExclVat, currency)}) · ميزانية التكاليف: ${round2(budgetSummary.policy.maxTotalCostPct)}% (${formatCurrency(budgetSummary.maxCostAmountExclVat, currency)})`
                  : `Target margin: ${round2(budgetSummary.policy.minProfitPct)}% (${formatCurrency(budgetSummary.minProfitAmountExclVat, currency)}) · Cost budget: ${round2(budgetSummary.policy.maxTotalCostPct)}% (${formatCurrency(budgetSummary.maxCostAmountExclVat, currency)})`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onUpdateProjectInfo && (
                <button
                  type="button"
                  onClick={handleToggleProjectStatus}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  {budgetSummary.isProjectClosed ? (
                    <>
                      <LockOpen className="w-3.5 h-3.5 text-teal-700" />
                      <span>{lang === 'ar' ? 'إعادة فتح المشروع' : 'Reopen Project'}</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-slate-600" />
                      <span>{lang === 'ar' ? 'إغلاق المشروع' : 'Close Project'}</span>
                    </>
                  )}
                </button>
              )}
              {onOpenBudgetPolicy && (
                <button
                  type="button"
                  onClick={onOpenBudgetPolicy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Percent className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تعديل الميزانية وحدود التنبيه' : 'Edit Budget Thresholds'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {(() => {
              const projMarginNear =
                !budgetSummary.isProfitBelowTarget &&
                budgetSummary.totalOverrunsExclVat > 0 &&
                budgetSummary.projectedProfitPct < budgetSummary.policy.minProfitPct + 5;
              const projMarginColor = budgetSummary.isProfitBelowTarget
                ? 'text-red-700'
                : projMarginNear
                ? 'text-violet-700'
                : 'text-emerald-700';
              const actualCostNear =
                !budgetSummary.isTotalCostExceeded &&
                budgetSummary.actualCostPct >= budgetSummary.policy.maxTotalCostPct * 0.85;
              const actualCostColor = budgetSummary.isTotalCostExceeded
                ? 'text-red-700'
                : actualCostNear
                ? 'text-violet-700'
                : 'text-emerald-700';
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg border bg-slate-50/70 border-slate-200">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700">
                        {budgetSummary.isProjectClosed
                          ? lang === 'ar'
                            ? 'صافي الربح الفعلي (بعد تحرير الفائض)'
                            : 'Final Realized Profit (Closed)'
                          : lang === 'ar'
                          ? 'الهامش التقديري المرتقب'
                          : 'Projected Estimated Margin'}
                      </span>
                      <span className={`font-mono-num font-bold ${projMarginColor}`}>
                        {budgetSummary.projectedProfitPct.toFixed(1)}% / {round2(budgetSummary.policy.minProfitPct)}%
                      </span>
                    </div>
                    <div className={`mt-1 font-mono-num text-base font-bold ${projMarginColor}`}>
                      {formatCurrency(budgetSummary.projectedProfitExclVat, currency)}
                      {budgetSummary.isProjectClosed && budgetSummary.releasedSurplusExclVat > 0 && (
                        <span className="text-[11px] font-normal text-slate-500 ms-2">
                          ({lang === 'ar' ? 'فائض محرّر' : 'released'}: +{formatCurrency(budgetSummary.releasedSurplusExclVat, currency)})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-lg border bg-slate-50/70 border-slate-200">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700">
                        {budgetSummary.isProjectClosed
                          ? lang === 'ar'
                            ? 'إجمالي التكاليف الفعلية النهائية'
                            : 'Final Actual Costs'
                          : lang === 'ar'
                          ? 'إجمالي التكاليف (فعلي + محجوز)'
                          : 'Total Costs (Actual + Reserved)'}
                      </span>
                      <span className={`font-mono-num font-bold ${actualCostColor}`}>
                        {budgetSummary.forecastCostPct.toFixed(1)}% / {round2(budgetSummary.policy.maxTotalCostPct)}%
                      </span>
                    </div>
                    <div className={`mt-1 font-mono-num text-base font-bold ${actualCostColor}`}>
                      {formatCurrency(budgetSummary.forecastTotalCostExclVat, currency)}
                      {!budgetSummary.isProjectClosed && (
                        <span className="text-[11px] font-normal text-slate-500 ms-2">
                          ({lang === 'ar' ? 'فعلي' : 'actual'}: {formatCurrency(budgetSummary.actualTotalCostExclVat, currency)} · {lang === 'ar' ? 'محجوز' : 'reserved'}: {formatCurrency(budgetSummary.reservedUnspentCostExclVat, currency)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {budgetSummary.buckets
                .filter((b) => !(state.projectInfo.projectMode === 'Labor Only' && b.key === 'materials'))
                .map((b) => {
                  const lbl = bucketLabels[b.key];
                  const valColor = b.isExceeded
                    ? 'text-red-700'
                    : b.isWarning
                    ? 'text-violet-700'
                    : 'text-emerald-700';
                  const barColor = b.isExceeded
                    ? 'bg-red-700'
                    : b.isWarning
                    ? 'bg-violet-700'
                    : 'bg-emerald-700';
                    const shareOfCostPct =
                      budgetSummary.policy.maxTotalCostPct > 0
                        ? round2((b.capPct / budgetSummary.policy.maxTotalCostPct) * 100)
                        : 0;
                    return (
                      <div
                        key={b.key}
                        className="p-3 rounded-lg border bg-slate-50/70 border-slate-200"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="font-semibold text-slate-700 truncate">
                            {lang === 'ar' ? lbl.ar : lbl.en}
                          </span>
                          <span className="font-mono-num font-bold text-slate-600 shrink-0">
                            {shareOfCostPct}%
                          </span>
                        </div>
                        <div className={`mt-1.5 font-mono-num text-xs font-bold ${valColor}`}>
                          {formatCurrency(b.actualAmountExclVat, currency)}
                        </div>
                        <div className="text-[10px] font-mono-num text-slate-500">
                          {lang === 'ar' ? 'المخصص' : 'Budget'}: {formatCurrency(b.capAmountExclVat, currency)}
                        </div>
                        <div className="mt-2 h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                          <div
                            className={`h-full ${barColor} transition-all`}
                            style={{ width: `${Math.min(100, b.utilizationPct)}%` }}
                          />
                        </div>
                        <div className="mt-1 text-[10px] text-slate-500">
                          <span className={`font-mono-num font-semibold ${valColor}`}>
                            {Math.min(999, b.utilizationPct).toFixed(1)}%
                          </span>{' '}
                          {lang === 'ar' ? 'من المخصص' : 'of budget'}
                        </div>
                      </div>
                    );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Actionable Operational Radar + Petty Cash & Payables Dossier */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* Actionable Alerts Command Queue */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 bg-slate-100/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {t(lang, 'alertsCenterTitle')}
            </h2>
            {allAlerts.length > 0 && (
              <div className="flex items-center gap-3 text-xs font-semibold font-mono-num">
                {criticalCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-red-700">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {criticalCount} {t(lang, 'alertsSeverityCritical')}
                  </span>
                )}
                {criticalCount > 0 && warningCount > 0 && (
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                )}
                {warningCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-violet-700">
                    <Clock className="w-3.5 h-3.5" />
                    {warningCount} {t(lang, 'alertsSeverityWarning')}
                  </span>
                )}
              </div>
            )}
          </div>

          {allAlerts.length > 0 && (
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap gap-1.5">
              {alertFilterTabs
                .filter((tab) => tab.id === 'all' || tab.count > 0)
                .map((tab) => {
                  const active = alertCategoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAlertCategoryFilter(tab.id)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}{' '}
                      <span className={`font-mono-num ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}

          {filteredAlerts.length === 0 ? (
            <div className="p-8 flex-1 flex items-center gap-2.5 text-sm text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'noActiveAlerts')}</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80">
              {(showAllAlerts ? filteredAlerts : filteredAlerts.slice(0, ALERTS_PREVIEW)).map((alert) => {
                const isCritical = alert.severity === 'critical';
                return (
                  <div
                    key={alert.id}
                    className="px-5 py-3.5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          {isCritical ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-red-700" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-violet-700" />
                          )}
                          {categoryLabel(alert.category)}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono-num font-semibold text-slate-600">
                          {alert.refCode}
                        </span>
                        {(alert.metricBadgeAr || alert.metricBadgeEn) && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`font-mono-num font-bold ${
                                isCritical ? 'text-red-700' : 'text-violet-700'
                              }`}
                            >
                              {lang === 'ar' ? alert.metricBadgeAr : alert.metricBadgeEn}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {lang === 'ar' ? alert.titleAr : alert.titleEn}
                      </div>
                      <div className="text-xs text-slate-600">
                        {lang === 'ar' ? alert.detailAr : alert.detailEn}
                      </div>
                    </div>

                    {alert.actionTarget && (
                      <button
                        type="button"
                        onClick={() => onExecuteAlertAction(alert.actionTarget!)}
                        className="self-start sm:self-center shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-700 hover:text-white border border-teal-200 hover:border-teal-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <span>
                          {lang === 'ar'
                            ? alert.actionTarget.actionLabelAr
                            : alert.actionTarget.actionLabelEn}
                        </span>
                        {lang === 'ar' ? (
                          <ArrowLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
              {filteredAlerts.length > ALERTS_PREVIEW && (
                <button
                  type="button"
                  onClick={() => setShowAllAlerts((v) => !v)}
                  className="w-full px-5 py-3 text-xs font-semibold text-teal-800 hover:bg-teal-50/60 text-center"
                >
                  {showAllAlerts
                    ? lang === 'ar'
                      ? 'عرض أقل'
                      : 'Show less'
                    : lang === 'ar'
                    ? `عرض كل التنبيهات (${filteredAlerts.length})`
                    : `Show all alerts (${filteredAlerts.length})`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Petty Cash & Payables Dossier */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between">
          <div>
            <div className="px-5 py-4 bg-slate-100/60 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {t(lang, 'phasePettyCashLimit')}
              </h2>
              <span
                className={`font-mono-num text-xs font-semibold ${
                  pettySummary.isOverPhaseLimit
                    ? 'text-red-700'
                    : phaseCapPct >= 80
                    ? 'text-violet-700'
                    : 'text-emerald-700'
                }`}
              >
                {phaseCapPct.toFixed(0)}%
              </span>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      pettySummary.isOverPhaseLimit
                        ? 'bg-red-700'
                        : phaseCapPct >= 80
                        ? 'bg-violet-700'
                        : 'bg-emerald-700'
                    }`}
                    style={{ width: `${phaseCapPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono-num">
                  <span
                    className={`font-semibold ${
                      pettySummary.isOverPhaseLimit
                        ? 'text-red-700'
                        : phaseCapPct >= 80
                        ? 'text-violet-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(pettySummary.totalExposureAgainstPhase, currency)}
                  </span>
                  <span className="text-slate-500">
                    {formatCurrency(pettySummary.maxPhaseInclVat, currency)}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 text-sm">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">
                    {lang === 'ar'
                      ? `سقف العهد (${pettySummary.capPct}% من العقد)`
                      : `Petty Cash Cap (${pettySummary.capPct}% of contract)`}
                  </span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatCurrency(pettySummary.maxPhaseInclVat, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">{t(lang, 'activeCustodyBalance')}</span>
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatCurrency(pettySummary.activeCustodyRemaining, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">{t(lang, 'statusCarriedForward')}</span>
                  <span
                    className={`font-mono-num font-semibold ${
                      pettySummary.totalCarriedForwardInclVat > 0
                        ? 'text-violet-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(pettySummary.totalCarriedForwardInclVat, currency)}
                  </span>
                </div>
              </div>

              {pettySummary.isOverPhaseLimit && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  <span>{t(lang, 'policyWarningExceeded')}</span>
                </div>
              )}
            </div>
          </div>

          <div className="px-5 py-3.5 bg-slate-100/60 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">
              {lang === 'ar' ? 'المتبقي للموردين والمؤجّرين' : 'Remaining Suppliers & Lessors'}
            </span>
            <span className="font-mono-num font-bold text-slate-900">
              {formatCurrency(totalUnpaidIncl, currency)}
            </span>
          </div>
        </div>
      </div>

      {/* Executive BOQ Cost & Progress Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-100/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            {lang === 'ar' ? 'ملخص بنود العقد' : 'BOQ Summary'}
          </h2>
          <span className="text-xs text-slate-600 font-mono-num">
            {t(lang, 'actualSupplySpend')} ({t(lang, 'exclVat')}):{' '}
            <strong className="text-slate-900">{formatCurrency(totalSuppliedExcl, currency)}</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 text-start whitespace-nowrap">{t(lang, 'itemCode')}</th>
                <th className="py-3 px-4 text-start">{t(lang, 'description')}</th>
                <th className="py-3 px-4 text-end whitespace-nowrap">{t(lang, 'sellRateExclVat')}</th>
                <th className="py-3 px-4 text-end whitespace-nowrap">{t(lang, 'totalDirectUnitCost')}</th>
                <th className="py-3 px-4 text-end whitespace-nowrap">
                  {t(lang, 'expectedProfit')} ({t(lang, 'exclVat')})
                </th>
                <th className="py-3 px-4 text-end whitespace-nowrap">{t(lang, 'completionPct')}</th>
                <th className="py-3 px-3 text-end whitespace-nowrap w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {boqMetrics.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-sm text-slate-500">
                    {t(lang, 'noData')}
                  </td>
                </tr>
              ) : (
                boqMetrics.map((m) => {
                  const valTone =
                    m.riskLevel === 'loss'
                      ? 'text-red-700'
                      : m.riskLevel === 'high' || m.riskLevel === 'medium'
                      ? 'text-violet-700'
                      : 'text-emerald-700';
                  return (
                    <tr key={m.boqItem.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {m.boqItem.itemCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-slate-700 whitespace-nowrap">
                        {formatCurrency(m.boqItem.sellRateExclVat, currency)}
                      </td>
                      <td className={`py-3 px-4 text-end font-mono-num font-semibold whitespace-nowrap ${valTone}`}>
                        {formatCurrency(m.totalDirectUnitCost, currency)}
                        <span className="ms-1.5 text-[11px] font-medium">
                          ({m.costRatioPct.toFixed(0)}%)
                        </span>
                      </td>
                      <td className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${valTone}`}>
                        {formatCurrency(m.expectedProfitExclVat, currency)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2.5">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-teal-700"
                              style={{ width: `${Math.min(100, m.completionPct)}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-xs font-semibold text-slate-800 w-11 text-end">
                            {m.completionPct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-end whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setBriefData(buildBoqItemBrief(state, m, lang))}
                          title={lang === 'ar' ? 'ملخص البند' : 'Item Brief'}
                          aria-label={lang === 'ar' ? 'ملخص البند' : 'Item Brief'}
                          className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {boqMetrics.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100/80 border-t border-slate-200 text-xs font-bold text-slate-900">
                  <td colSpan={2} className="py-3 px-4">
                    {t(lang, 'total')} ({boqMetrics.length})
                  </td>
                  <td className="py-3 px-4 text-end font-mono-num">
                    {formatCurrency(totalSellExcl, currency)}
                  </td>
                  <td
                    className={`py-3 px-4 text-end font-mono-num ${
                      overviewCostTone === 'red'
                        ? 'text-red-700'
                        : overviewCostTone === 'violet'
                        ? 'text-violet-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(boqDirectCostExcl, currency)}
                    <span className="ms-1.5 text-[11px] font-medium">
                      ({boqDirectCostPct.toFixed(0)}%)
                    </span>
                  </td>
                  <td
                    className={`py-3 px-4 text-end font-mono-num ${
                      boqDirectSpreadExcl < 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(boqDirectSpreadExcl, currency)}
                  </td>
                  <td className="py-3 px-4 text-end font-mono-num text-teal-700">
                    {weightedProgressPct.toFixed(1)}%
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
      {onUpdateProjectInfo && (
        <ContractTermsDrawer
          open={termsOpen}
          state={state}
          lang={lang}
          onClose={() => setTermsOpen(false)}
          onSave={onUpdateProjectInfo}
        />
      )}
    </div>
  );
}
