import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { ActiveTab, AlertActionTarget, DocumentStudioRequest, Language, ProjectAlertCategory, ProjectInfo, ProjectState, VatRemittance } from '../types';
import {
  computeAllBoqMetrics,
  computeBudgetControlSummary,
  computeEquipmentRentalMetrics,
  computeProjectAlerts,
  computeSupplyMetrics,
  formatCurrency,
  round2,
} from '../utils/calculations';
import { computeReportEligibility } from '../utils/reportEligibility';
import { computeContractorSettlementSummary, computeProjectCashAllocation, computeProjectCashFlow, computeProjectVatSummary } from '../utils/settlementLedger';
import { VatSummaryCard } from './VatSummaryCard';
import { CashFlowChart } from './CashFlowChart';
import { BudgetLimitsChart, ProgressSupplyChart } from './OverviewCharts';
import { ProjectCashCard } from './ProjectCashCard';
import { LedgerStatStrip, SectionHeader } from './ui/ArchitecturalKit';
import { NextStepBar } from './ui/WorkflowGate';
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
  onAddVatRemittance?: (remittance: Omit<VatRemittance, 'id'>) => void;
  onDeleteVatRemittance?: (id: string) => void;
  /** Present only while the workspace holds the blank starter project */
  onCreateFirstProject?: () => void;
  onOpenDemo?: () => void;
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
  onAddVatRemittance,
  onDeleteVatRemittance,
  onCreateFirstProject,
  onOpenDemo,
}: OverviewModuleProps) {
  const currency = state.projectInfo.currency || 'SAR';
  const boqMetrics = computeAllBoqMetrics(state);
  const budgetSummary = useMemo(() => computeBudgetControlSummary(state), [state]);
  const cashAllocation = useMemo(() => computeProjectCashAllocation(state), [state]);
  const cashFlow = useMemo(() => computeProjectCashFlow(state), [state]);
  const vatSummary = useMemo(() => computeProjectVatSummary(state), [state]);
  const reportEligibility = useMemo(() => computeReportEligibility(state), [state]);

  const [alertCategoryFilter, setAlertCategoryFilter] = useState<'all' | ProjectAlertCategory>('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [activeDetailPanel, setActiveDetailPanel] = useState<'cashflow' | 'vat' | 'budget' | 'progress' | null>(null);
  const [briefData, setBriefData] = useState<QuickBriefData | null>(null);
  const ALERTS_PREVIEW = 4;

  const weightedProgressPct = useMemo(() => {
    const totalSell = boqMetrics.reduce((s, m) => s + m.totalSellExclVat, 0);
    if (totalSell <= 0) return 0;
    return round2(boqMetrics.reduce((s, m) => s + m.completionPct * m.totalSellExclVat, 0) / totalSell);
  }, [boqMetrics]);
  const allAlerts = useMemo(() => computeProjectAlerts(state), [state]);
  // Amounts owed because of deliveries/rentals (suppliers) and executed work (contractors)
  const dues = useMemo(() => {
    const sup = computeSupplyMetrics(state).filter((m) => m.remainingBalanceInclVat > 0.01);
    const rent = computeEquipmentRentalMetrics(state).filter((m) => m.remainingBalanceInclVat > 0.01);
    const names = new Set(
      [...state.progressMeasurements.map((p) => p.subcontractorName), ...(state.subcontractorPayments ?? []).map((p) => p.subcontractorName)]
        .map((n) => n.trim())
        .filter(Boolean)
    );
    let contractors = 0;
    let contractorCount = 0;
    for (const n of names) {
      const bal = computeContractorSettlementSummary(state, n).netBalanceInclVat;
      if (bal > 0.01) {
        contractors += bal;
        contractorCount += 1;
      }
    }
    return {
      suppliers: round2(sup.reduce((s, m) => s + m.remainingBalanceInclVat, 0) + rent.reduce((s, m) => s + m.remainingBalanceInclVat, 0)),
      supplierInvoices: sup.length + rent.length,
      contractors: round2(contractors),
      contractorCount,
    };
  }, [state]);
  const filteredAlerts = useMemo(
    () =>
      alertCategoryFilter === 'all'
        ? allAlerts
        : allAlerts.filter((a) => a.category === alertCategoryFilter),
    [allAlerts, alertCategoryFilter]
  );

  const criticalCount = allAlerts.filter((a) => a.severity === 'critical').length;
  const warningCount = allAlerts.filter((a) => a.severity === 'warning').length;

  const expectedProfitExcl = budgetSummary.projectedProfitExclVat;
  const profitMarginPct = budgetSummary.projectedProfitPct;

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

  if (onCreateFirstProject) {
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
        <h1 className="t-page">{lang === 'ar' ? 'ابدأ بإنشاء مشروعك الأول' : 'Create your first project'}</h1>
        <button
          type="button"
          onClick={onCreateFirstProject}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
        >
          {lang === 'ar' ? 'مشروع جديد' : 'New project'}
        </button>
        {onOpenDemo && (
          <div className="pt-2 text-xs text-slate-600">
            {lang === 'ar' ? 'أو استعرض البرنامج على ' : 'Or explore the app on '}
            <button type="button" onClick={onOpenDemo} className="font-semibold text-teal-700 hover:underline">
              {lang === 'ar' ? 'المشروع التجريبي' : 'the demo project'}
            </button>
          </div>
        )}
      </div>
    );
  }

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
            <span className="font-mono-num">
              {t(lang, 'startDate')}: {state.projectInfo.startDate || '—'}
            </span>
          </>
        }
        reports={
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
        }
      />

      <NextStepBar state={state} lang={lang} />

      <LedgerStatStrip
        items={[
          {
            label: lang === 'ar' ? 'التكاليف الفعلية حتى تاريخه' : 'Actual costs to date',
            value: formatCurrency(budgetSummary.actualTotalCostExclVat, currency),
            subValue:
              budgetSummary.contractValueExclVat > 0
                ? lang === 'ar'
                  ? `${budgetSummary.actualCostPct.toFixed(0)}% من قيمة العقد · قبل الضريبة`
                  : `${budgetSummary.actualCostPct.toFixed(0)}% of contract · excl. VAT`
                : undefined,
          },
          {
            label: lang === 'ar' ? 'مستحقات الموردين' : 'Payable to suppliers',
            value: formatCurrency(dues.suppliers, currency),
            subValue: lang === 'ar' ? `عن ${dues.supplierInvoices} فاتورة توريد/إيجار` : `${dues.supplierInvoices} unpaid invoice(s)`,
            tone: dues.suppliers > 0.01 ? 'red' : 'emerald',
          },
          {
            label: lang === 'ar' ? 'مستحقات مقاولي الباطن' : 'Payable to subcontractors',
            value: formatCurrency(dues.contractors, currency),
            subValue: lang === 'ar' ? `عن إنجاز ${dues.contractorCount} مقاول` : `for work by ${dues.contractorCount} contractor(s)`,
            tone: dues.contractors > 0.01 ? 'red' : 'emerald',
          },
          {
            label: budgetSummary.isProjectClosed
              ? lang === 'ar'
                ? 'صافي الهامش'
                : 'Final profit'
              : lang === 'ar'
              ? 'صافي الهامش التقديري'
              : 'Estimated net profit',
            value: formatCurrency(expectedProfitExcl, currency),
            subValue:
              lang === 'ar'
                ? `${profitMarginPct.toFixed(1)}% · المستهدف ${round2(budgetSummary.policy.minProfitPct)}%`
                : `${profitMarginPct.toFixed(1)}% · target ${round2(budgetSummary.policy.minProfitPct)}%`,
            tone: expectedProfitExcl < 0 || budgetSummary.isProfitBelowTarget ? 'red' : 'emerald',
          },
        ]}
      />

      {budgetSummary.contractValueExclVat > 0 && <ProjectCashCard lang={lang} cash={cashAllocation} />}

      {/* Summary-first Analytical Strip — net outcomes visible at a glance, deeper charts on demand */}
      {(budgetSummary.contractValueExclVat > 0 || vatSummary.outputVat > 0.005 || vatSummary.inputVat > 0.005) && (() => {
        const hasCashflow = budgetSummary.contractValueExclVat > 0 && cashFlow.daily.length > 0;
        const hasVat = vatSummary.outputVat > 0.005 || vatSummary.inputVat > 0.005;
        const hasBudget = budgetSummary.contractValueExclVat > 0;
        const vatRem = vatSummary.netRemainingVat;
        const vatSettled = Math.abs(vatRem) < 0.01 && Math.abs(vatSummary.netVat) > 0.01;
        const budgetUsedPct = budgetSummary.maxCostAmountExclVat > 0
          ? round2((budgetSummary.actualTotalCostExclVat / budgetSummary.maxCostAmountExclVat) * 100)
          : 0;
        const endingCash = round2(cashFlow.totalInInclVat - cashFlow.totalOutInclVat);
        const lowestCash = cashFlow.lowest?.amountInclVat ?? 0;
        type DetailTile = {
          id: 'cashflow' | 'vat' | 'budget' | 'progress';
          show: boolean;
          label: string;
          value: string;
          sub: string;
          tone?: 'default' | 'emerald' | 'amber' | 'red';
        };
        const allTiles: DetailTile[] = [
          {
            id: 'cashflow',
            show: hasCashflow,
            label: lang === 'ar' ? 'التدفق النقدي' : 'Cash Flow',
            value: formatCurrency(endingCash, currency),
            sub:
              lowestCash < -0.01
                ? lang === 'ar'
                  ? `أدنى سيولة: ${formatCurrency(lowestCash, currency)}`
                  : `Lowest: ${formatCurrency(lowestCash, currency)}`
                : lang === 'ar'
                ? 'سيولة موجبة طوال المشروع'
                : 'Positive liquidity throughout',
            tone: lowestCash < -0.01 ? 'amber' : 'emerald',
          },
          {
            id: 'vat',
            show: hasVat,
            label: lang === 'ar' ? 'ضريبة القيمة المضافة' : 'VAT Position',
            value: vatSettled
              ? lang === 'ar' ? 'مسدّدة' : 'Settled'
              : formatCurrency(Math.abs(vatRem), currency),
            sub: vatSettled
              ? lang === 'ar'
                ? `سُدّد للهيئة: ${formatCurrency(vatSummary.totalRemittedVat, currency)}`
                : `Remitted: ${formatCurrency(vatSummary.totalRemittedVat, currency)}`
              : vatRem < -0.01
              ? lang === 'ar' ? 'رصيد دائن قابل للاسترداد' : 'Refundable VAT credit'
              : lang === 'ar' ? 'متبقي مستحق للهيئة' : 'Remaining payable to ZATCA',
            tone: vatSettled || vatRem < -0.01 ? 'emerald' : 'amber',
          },
          {
            id: 'budget',
            show: hasBudget,
            label: lang === 'ar' ? 'حدود الميزانية' : 'Budget Limits',
            value: `${budgetUsedPct}%`,
            sub:
              budgetSummary.totalOverrunsExclVat > 0.01
                ? lang === 'ar'
                  ? `تجاوزات: ${formatCurrency(budgetSummary.totalOverrunsExclVat, currency)}`
                  : `Overruns: ${formatCurrency(budgetSummary.totalOverrunsExclVat, currency)}`
                : lang === 'ar'
                ? 'ضمن السقف المعتمد'
                : 'Within approved cap',
            tone: budgetSummary.totalOverrunsExclVat > 0.01 ? 'red' : 'emerald',
          },
          {
            id: 'progress',
            show: hasBudget,
            label: lang === 'ar' ? 'الإنجاز والتوريد' : 'Progress & Supply',
            value: `${weightedProgressPct}%`,
            sub: lang === 'ar' ? `${boqMetrics.length} بند في جدول الكميات` : `${boqMetrics.length} BOQ items`,
            tone: 'default',
          },
        ];
        const tiles = allTiles.filter((item) => item.show);

        const togglePanel = (id: 'cashflow' | 'vat' | 'budget' | 'progress') =>
          setActiveDetailPanel((prev) => (prev === id ? null : id));

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {tiles.map((tile) => {
                const open = activeDetailPanel === tile.id;
                const valColor =
                  tile.tone === 'red'
                    ? 'text-red-700'
                    : tile.tone === 'amber'
                    ? 'text-amber-800'
                    : tile.tone === 'emerald'
                    ? 'text-emerald-700'
                    : 'text-slate-900';
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => togglePanel(tile.id)}
                    aria-expanded={open}
                    className={`text-start p-4 rounded-xl border transition-all ${
                      open
                        ? 'bg-teal-50/50 border-teal-600 ring-1 ring-teal-600/20'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
                      <span>{tile.label}</span>
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-teal-700">
                        <span>{open ? (lang === 'ar' ? 'إخفاء' : 'Hide') : lang === 'ar' ? 'التفاصيل' : 'Details'}</span>
                        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </span>
                    </div>
                    <div className={`mt-1.5 font-mono-num text-base font-bold ${valColor}`}>{tile.value}</div>
                    <div className="mt-1 text-[11px] text-slate-500 truncate">{tile.sub}</div>
                  </button>
                );
              })}
            </div>

            {activeDetailPanel === 'cashflow' && hasCashflow && (
              <CashFlowChart lang={lang} flow={cashFlow} />
            )}
            {activeDetailPanel === 'vat' && hasVat && (
              <VatSummaryCard
                lang={lang}
                vat={vatSummary}
                remittances={state.vatRemittances ?? []}
                onAddRemittance={onAddVatRemittance}
                onDeleteRemittance={onDeleteVatRemittance}
              />
            )}
            {activeDetailPanel === 'budget' && hasBudget && (
              <BudgetLimitsChart lang={lang} budget={budgetSummary} />
            )}
            {activeDetailPanel === 'progress' && hasBudget && (
              <ProgressSupplyChart lang={lang} state={state} alerts={allAlerts} onOpenProgress={() => onNavigate('progress')} />
            )}
          </div>
        );
      })()}

      {/* Actionable Operational Radar + Petty Cash & Payables Dossier */}
      <div>
        {/* Actionable Alerts Command Queue */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 bg-slate-100/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h2 className="t-section">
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

      </div>

      <QuickBriefModal data={briefData} lang={lang} onClose={() => setBriefData(null)} />
    </div>
  );
}
