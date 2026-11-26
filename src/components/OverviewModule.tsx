import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { AlertActionTarget, Language, ProjectAlertCategory, ProjectState } from '../types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  computeProjectAlerts,
  computeSupplyMetrics,
  formatCurrency,
  round2,
} from '../utils/calculations';
import { RiskBadge } from './RiskBadge';
import { LedgerStatStrip, SectionHeader } from './ui/ArchitecturalKit';

interface OverviewModuleProps {
  state: ProjectState;
  lang: Language;
  onExecuteAlertAction: (target: AlertActionTarget) => void;
}

export function OverviewModule({ state, lang, onExecuteAlertAction }: OverviewModuleProps) {
  const currency = state.projectInfo.currency || 'SAR';
  const boqMetrics = computeAllBoqMetrics(state);
  const supplyMetrics = computeSupplyMetrics(state);
  const pettySummary = computePettyCashSummary(state);

  const [alertCategoryFilter, setAlertCategoryFilter] = useState<'all' | ProjectAlertCategory>('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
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
  const totalCostExcl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostExclVat, 0));
  const totalCostIncl = round2(boqMetrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0));
  const expectedProfitExcl = round2(totalSellExcl - totalCostExcl);
  const profitMarginPct = totalSellExcl > 0 ? round2((expectedProfitExcl / totalSellExcl) * 100) : 0;
  const directCostSharePct =
    totalSellExcl > 0 ? Math.min(100, Math.max(0, round2((totalCostExcl / totalSellExcl) * 100))) : 0;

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
  const totalUnpaidIncl = round2(supplyMetrics.reduce((s, d) => s + d.remainingBalanceInclVat, 0));

  const atRiskCount = boqMetrics.filter(
    (m) => m.riskLevel === 'high' || m.riskLevel === 'loss'
  ).length;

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
    }
  };

  const alertFilterTabs: Array<{ id: 'all' | ProjectAlertCategory; label: string; count: number }> = [
    { id: 'all', label: t(lang, 'alertsAllCategories'), count: allAlerts.length },
    { id: 'waste', label: t(lang, 'alertCatWaste'), count: allAlerts.filter((a) => a.category === 'waste').length },
    { id: 'progress_delay', label: t(lang, 'alertCatProgress'), count: allAlerts.filter((a) => a.category === 'progress_delay').length },
    { id: 'supply_delay', label: t(lang, 'alertCatSupply'), count: allAlerts.filter((a) => a.category === 'supply_delay').length },
    { id: 'payment_delay', label: t(lang, 'alertCatPayments'), count: allAlerts.filter((a) => a.category === 'payment_delay').length },
    { id: 'boq_risk', label: t(lang, 'alertCatBoqRisk'), count: allAlerts.filter((a) => a.category === 'boq_risk').length },
    { id: 'petty_cash', label: t(lang, 'alertCatPettyCash'), count: allAlerts.filter((a) => a.category === 'petty_cash').length },
  ];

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
          <div className="flex items-center gap-3 text-xs text-slate-500 font-mono-num">
            <span>
              {t(lang, 'startDate')}:{' '}
              <strong className="text-slate-800">{state.projectInfo.startDate || '—'}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {boqMetrics.length} {lang === 'ar' ? 'بند' : 'BOQ'}
            </span>
          </div>
        }
      />

      {/* Unified Architectural Financial Ledger Strip + Cost/Margin Proportional Bar */}
      <LedgerStatStrip
        items={[
          {
            label: t(lang, 'contractRevenue'),
            value: formatCurrency(totalSellIncl, currency),
            subValue: `${t(lang, 'exclVat')}: ${formatCurrency(totalSellExcl, currency)}`,
          },
          {
            label: t(lang, 'estimatedDirectCost'),
            value: formatCurrency(totalCostIncl, currency),
            subValue: `${t(lang, 'exclVat')}: ${formatCurrency(totalCostExcl, currency)}`,
            trailing: (
              <span className="font-mono-num text-xs font-semibold text-slate-600">
                {directCostSharePct.toFixed(1)}%
              </span>
            ),
          },
          {
            label: t(lang, 'expectedGrossProfit'),
            value: formatCurrency(expectedProfitExcl, currency),
            subValue: lang === 'ar' ? 'قبل الضريبة — الضريبة ليست ربحاً' : 'Before VAT — VAT is not profit',
            tone: expectedProfitExcl >= 0 ? 'emerald' : 'red',
            trailing: (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold font-mono-num ${
                  expectedProfitExcl >= 0 ? 'text-emerald-700' : 'text-red-700'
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
                {lang === 'ar' ? 'تكلفة مباشرة' : 'Direct Cost'}:{' '}
                <strong className="text-slate-900">{directCostSharePct.toFixed(1)}%</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {t(lang, 'profitMargin')}:{' '}
                <strong className={expectedProfitExcl >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                  {profitMarginPct.toFixed(1)}%
                </strong>
              </span>
            </div>
            <div className="flex-1 h-2 bg-slate-200 rounded-sm overflow-hidden flex">
              <div
                className="bg-slate-700 h-full transition-all"
                style={{ width: `${directCostSharePct}%` }}
                title={`${t(lang, 'estimatedDirectCost')} ${directCostSharePct}%`}
              />
              {expectedProfitExcl > 0 && (
                <div
                  className="bg-teal-700 h-full transition-all"
                  style={{ width: `${Math.max(0, 100 - directCostSharePct)}%` }}
                  title={`${t(lang, 'expectedGrossProfit')} ${profitMarginPct}%`}
                />
              )}
            </div>
          </div>
        }
      />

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
                  <span className="inline-flex items-center gap-1 text-amber-700">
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
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            isCritical ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {isCritical ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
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
                                isCritical ? 'text-red-700' : 'text-amber-800'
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
              <span className="font-mono-num text-xs font-semibold text-slate-600">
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
                        : phaseCapPct > 80
                        ? 'bg-amber-700'
                        : 'bg-teal-700'
                    }`}
                    style={{ width: `${phaseCapPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 font-mono-num">
                  <span>{formatCurrency(pettySummary.totalExposureAgainstPhase, currency)}</span>
                  <span>{formatCurrency(pettySummary.maxPhaseInclVat, currency)}</span>
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 text-sm">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">{t(lang, 'earnedFromProgressLabel')}</span>
                  <span className="font-mono-num font-semibold text-slate-900">
                    {formatCurrency(pettySummary.earnedAllowanceInclVat, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">{t(lang, 'activeCustodyBalance')}</span>
                  <span className="font-mono-num font-semibold text-teal-700">
                    {formatCurrency(pettySummary.activeCustodyRemaining, currency)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs">{t(lang, 'statusCarriedForward')}</span>
                  <span className="font-mono-num font-semibold text-amber-700">
                    {formatCurrency(pettySummary.totalCarriedForwardInclVat, currency)}
                  </span>
                </div>
              </div>

              {pettySummary.isOverPhaseLimit && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t(lang, 'policyWarningExceeded')}</span>
                </div>
              )}
            </div>
          </div>

          <div className="px-5 py-3.5 bg-slate-100/60 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">{t(lang, 'totalRemainingSuppliers')}</span>
            <span className="font-mono-num font-bold text-slate-900">
              {formatCurrency(totalUnpaidIncl, currency)}
            </span>
          </div>
        </div>
      </div>

      {/* Executive BOQ Cost & Progress Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-100/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              {lang === 'ar'
                ? 'ملخص بنود العقد والربحية والإنجاز'
                : 'Master BOQ Profitability & Execution Summary'}
            </h2>
            {atRiskCount > 0 && (
              <span className="text-xs font-semibold text-red-700">
                · {atRiskCount} {t(lang, 'filterRiskAttention')}
              </span>
            )}
          </div>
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
                <th className="py-3 px-4 text-start whitespace-nowrap">{t(lang, 'riskRating')}</th>
                <th className="py-3 px-4 text-end whitespace-nowrap">
                  {t(lang, 'expectedProfit')} ({t(lang, 'exclVat')})
                </th>
                <th className="py-3 px-4 text-end whitespace-nowrap">{t(lang, 'completionPct')}</th>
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
                boqMetrics.map((m) => (
                  <tr key={m.boqItem.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                      {m.boqItem.itemCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {m.boqItem.scopeType === 'Labor Only'
                          ? t(lang, 'modeLaborOnly')
                          : t(lang, 'modeSupplyInstall')}{' '}
                        ·{' '}
                        <span className="font-mono-num">
                          {m.boqItem.contractQty} {m.boqItem.unit}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-slate-700 whitespace-nowrap">
                      {formatCurrency(m.boqItem.sellRateExclVat, currency)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrency(m.totalDirectUnitCost, currency)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <RiskBadge level={m.riskLevel} ratioPct={m.costRatioPct} lang={lang} />
                    </td>
                    <td
                      className={`py-3 px-4 text-end font-mono-num font-bold whitespace-nowrap ${
                        m.expectedProfitExclVat >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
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
                  </tr>
                ))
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
                  <td className="py-3 px-4 text-end font-mono-num">
                    {formatCurrency(totalCostExcl, currency)}
                  </td>
                  <td className="py-3 px-4 font-mono-num text-slate-600">
                    {directCostSharePct.toFixed(1)}%
                  </td>
                  <td
                    className={`py-3 px-4 text-end font-mono-num ${
                      expectedProfitExcl >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(expectedProfitExcl, currency)}
                  </td>
                  <td className="py-3 px-4 text-end font-mono-num text-teal-700">
                    {weightedProgressPct.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
