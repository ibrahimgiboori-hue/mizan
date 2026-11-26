import { FileSpreadsheet, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { Language, ProjectState, ReportFilter } from '../types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  formatCurrency,
  formatNumber,
  expenseInclVat,
  getExpenseAmounts,
  getMeasurementPayable,
  getSubcontractorRateForItem,
  round2,
} from '../utils/calculations';
import { loadExcel } from '../utils/excelLazy';
import { buildDynamicReportTitle, matchesDateFilter } from '../utils/reportUtils';
import { DateRangeFilter, ExportPrintButtons, PrintHeader } from './ui/DataBits';
import { getKnownPartnerNames } from '../utils/partners';
import { RiskBadge } from './RiskBadge';
import { SectionHeader } from './ui/ArchitecturalKit';

interface ReportsModuleProps {
  state: ProjectState;
  lang: Language;
  onExportReportLogged: (reportNumber: 1 | 2 | 3 | 4) => void;
}

const EMPTY_FILTER: ReportFilter = {
  specificDate: '',
  dateFrom: '',
  dateTo: '',
  boqItemId: '',
  supplierName: '',
  subcontractorName: '',
};

export function ReportsModule({ state, lang, onExportReportLogged }: ReportsModuleProps) {
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;

  const [filter, setFilter] = useState<ReportFilter>(EMPTY_FILTER);
  const [activeReport, setActiveReport] = useState<1 | 2 | 3 | 4>(1);

  const uniqueSuppliers = useMemo(
    () => getKnownPartnerNames(state, 'supplier'),
    [state]
  );

  const uniqueSubcontractors = useMemo(
    () => getKnownPartnerNames(state, 'subcontractor'),
    [state]
  );

  const filteredBoq = useMemo(() => {
    return computeAllBoqMetrics(state).filter((m) => {
      if (filter.boqItemId && m.boqItem.id !== filter.boqItemId) return false;
      if (filter.supplierName && m.boqItem.primarySupplierName !== filter.supplierName)
        return false;
      if (filter.subcontractorName) {
        const matchesMain = m.boqItem.laborSubcontractorName === filter.subcontractorName;
        const matchesSplit = m.boqItem.laborSplits?.some(
          (sp) => sp.subcontractorName === filter.subcontractorName
        );
        if (!matchesMain && !matchesSplit) return false;
      }
      return true;
    });
  }, [state, filter]);

  const filteredMeasurements = useMemo(() => {
    return state.progressMeasurements.filter((p) => {
      if (!matchesDateFilter(p.date, filter)) return false;
      if (filter.boqItemId && p.boqItemId !== filter.boqItemId) return false;
      if (filter.subcontractorName && p.subcontractorName !== filter.subcontractorName)
        return false;
      return true;
    });
  }, [state.progressMeasurements, filter]);

  const filteredSupplies = useMemo(() => {
    return computeSupplyMetrics(state).filter((s) => {
      if (!matchesDateFilter(s.delivery.date, filter)) return false;
      if (filter.boqItemId && s.delivery.boqItemId !== filter.boqItemId) return false;
      if (filter.supplierName && s.delivery.supplierName !== filter.supplierName) return false;
      return true;
    });
  }, [state, filter]);

  const filteredExpenses = useMemo(() => {
    return state.pettyCashExpenses.filter((e) => matchesDateFilter(e.date, filter));
  }, [state.pettyCashExpenses, filter]);

  const pettySummary = computePettyCashSummary(state);

  const handleExport = async (reportNum: 1 | 2 | 3 | 4) => {
    const { exportCustomReport } = await loadExcel();
    exportCustomReport(reportNum, state, filter, lang);
    onExportReportLogged(reportNum);
  };

  const reportCards: Array<{ num: 1 | 2 | 3 | 4; title: string; countLabel: string }> = [
    {
      num: 1,
      title: buildDynamicReportTitle(1, state, filter, lang),
      countLabel: `${filteredBoq.length} ${lang === 'ar' ? 'بند' : 'items'}`,
    },
    {
      num: 2,
      title: buildDynamicReportTitle(2, state, filter, lang),
      countLabel: `${filteredMeasurements.length} ${lang === 'ar' ? 'قياس' : 'entries'}`,
    },
    {
      num: 3,
      title: buildDynamicReportTitle(3, state, filter, lang),
      countLabel: `${filteredSupplies.length} ${lang === 'ar' ? 'توريد' : 'deliveries'}`,
    },
    {
      num: 4,
      title: buildDynamicReportTitle(4, state, filter, lang),
      countLabel: `${filteredExpenses.length} ${lang === 'ar' ? 'مصروف' : 'expenses'}`,
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'reportsTitle')}
        subtitle={t(lang, 'reportsSubtitle')}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-800">
              {state.projectInfo.quotationRef}
            </span>
            <span aria-hidden="true">·</span>
            <span>{lang === 'ar' ? 'تصدير Excel متعدد الأوراق' : 'Multi-sheet Excel Export'}</span>
          </>
        }
        actions={
          <>
          <ExportPrintButtons
            lang={lang}
            onExport={() => handleExport(activeReport)}
            exportLabel={lang === 'ar' ? 'تصدير التقرير المحدد' : 'Export selected report'}
          />
          <button
            onClick={() => setFilter(EMPTY_FILTER)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t(lang, 'clearFilters')}</span>
          </button>
          </>
        }
      />

      {/* Multi-Criteria Filter Bar */}
      <PrintHeader
        title={buildDynamicReportTitle(activeReport, state, filter, lang)}
        subtitle={state.projectInfo.quotationRef}
      />
      <div className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <DateRangeFilter
          lang={lang}
          from={filter.dateFrom}
          to={filter.dateTo}
          onChange={(f, tt) => setFilter({ ...filter, specificDate: '', dateFrom: f, dateTo: tt })}
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'filterBoqItem')}
            </label>
            <select
              value={filter.boqItemId}
              onChange={(e) => setFilter({ ...filter, boqItemId: e.target.value })}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{t(lang, 'allItems')}</option>
              {state.boqItems.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.itemCode} — {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'filterSupplier')}
            </label>
            <select
              value={filter.supplierName}
              onChange={(e) => setFilter({ ...filter, supplierName: e.target.value })}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{t(lang, 'allSuppliers')}</option>
              {uniqueSuppliers.map((sup) => (
                <option key={sup} value={sup}>
                  {sup}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t(lang, 'filterSubcontractor')}
            </label>
            <select
              value={filter.subcontractorName}
              onChange={(e) => setFilter({ ...filter, subcontractorName: e.target.value })}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">{t(lang, 'allSubcontractors')}</option>
              {uniqueSubcontractors.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4 Dynamic Report Selector Cards */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
        {reportCards.map((rc) => {
          const isSelected = activeReport === rc.num;
          return (
            <div
              key={rc.num}
              className={`border rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors ${
                isSelected
                  ? 'bg-teal-50/40 border-teal-600'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveReport(rc.num)}
                className="text-start w-full"
              >
                <div className="text-sm font-bold text-slate-900 leading-snug">{rc.title}</div>
                <div className="text-xs text-slate-500 font-mono-num mt-1">{rc.countLabel}</div>
              </button>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveReport(rc.num)}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  {lang === 'ar' ? 'معاينة التقرير' : 'Preview Report'}
                </button>
                <button
                  type="button"
                  onClick={() => handleExport(rc.num)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{t(lang, 'exportReportBtn')}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Preview Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            {reportCards.find((r) => r.num === activeReport)?.title}
          </h3>
          <button
            onClick={() => handleExport(activeReport)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap self-start sm:self-auto"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t(lang, 'exportReportBtn')}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          {activeReport === 1 && (
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'itemCode')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'description')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'totalDirectUnitCost')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'riskRating')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'contractRevenue')} ({t(lang, 'inclVat')})</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'expectedProfit')} ({t(lang, 'exclVat')})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBoq.map((m) => (
                  <tr key={m.boqItem.id}>
                    <td className="py-3 px-4 font-mono-num font-semibold">{m.boqItem.itemCode}</td>
                    <td className="py-3 px-4">
                      {lang === 'ar' ? m.boqItem.descriptionAr : m.boqItem.descriptionEn}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num">
                      {formatCurrency(m.totalDirectUnitCost, currency)}
                    </td>
                    <td className="py-3 px-4">
                      <RiskBadge level={m.riskLevel} ratioPct={m.costRatioPct} lang={lang} />
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num">
                      {formatCurrency(m.totalSellInclVat, currency)}
                    </td>
                    <td
                      className={`py-3 px-4 text-end font-mono-num font-semibold ${
                        m.expectedProfitExclVat >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(m.expectedProfitExclVat, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
              {filteredBoq.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                    <td colSpan={4} className="py-3 px-4 text-start text-slate-700">
                      {t(lang, 'total')}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-slate-900">
                      {formatCurrency(
                        round2(filteredBoq.reduce((s, m) => s + m.totalSellInclVat, 0)),
                        currency
                      )}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                      {formatCurrency(
                        round2(filteredBoq.reduce((s, m) => s + m.expectedProfitExclVat, 0)),
                        currency
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}

          {activeReport === 2 && (
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'itemCode')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'subcontractor')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'newlyExecutedQty')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'exclVat')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'inclVat')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMeasurements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filteredMeasurements.map((p) => {
                    const boq = state.boqItems.find((b) => b.id === p.boqItemId);
                    const rate = boq ? getSubcontractorRateForItem(boq, p.subcontractorName) : 0;
                    const excl = round2(p.newlyExecutedQty * rate);
                    return (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-mono-num text-xs">{p.date}</td>
                        <td className="py-3 px-4 font-mono-num font-semibold">{boq?.itemCode}</td>
                        <td className="py-3 px-4">{p.subcontractorName}</td>
                        <td className="py-3 px-4 text-end font-mono-num">
                          {formatNumber(p.newlyExecutedQty)} {boq?.unit}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num">
                          {formatCurrency(excl, currency)}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num font-semibold">
                          {formatCurrency(getMeasurementPayable(state, p).incl, currency)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredMeasurements.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                    <td colSpan={4} className="py-3 px-4 text-start text-slate-700">
                      {t(lang, 'total')}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-slate-900">
                      {formatCurrency(
                        round2(
                          filteredMeasurements.reduce((s, p) => {
                            const boq = state.boqItems.find((b) => b.id === p.boqItemId);
                            const rate = boq
                              ? getSubcontractorRateForItem(boq, p.subcontractorName)
                              : 0;
                            return s + p.newlyExecutedQty * rate;
                          }, 0)
                        ),
                        currency
                      )}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-teal-800">
                      {formatCurrency(
                        round2(
                          filteredMeasurements.reduce((s, p) => s + getMeasurementPayable(state, p).incl, 0)
                        ),
                        currency
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}

          {activeReport === 3 && (
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'material')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'supplier')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'inclVat')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'paidAmount')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'remainingBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSupplies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                ) : (
                  filteredSupplies.map((s) => (
                    <tr key={s.delivery.id}>
                      <td className="py-3 px-4 font-mono-num text-xs">{s.delivery.date}</td>
                      <td className="py-3 px-4">{s.material?.materialName}</td>
                      <td className="py-3 px-4">{s.delivery.supplierName}</td>
                      <td className="py-3 px-4 text-end font-mono-num">
                        {formatCurrency(s.totalInclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                        {formatCurrency(s.paidAmountInclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-red-700 font-semibold">
                        {formatCurrency(s.remainingBalanceInclVat, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredSupplies.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                    <td colSpan={3} className="py-3 px-4 text-start text-slate-700">
                      {t(lang, 'total')}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-slate-900">
                      {formatCurrency(
                        round2(filteredSupplies.reduce((s, r) => s + r.totalInclVat, 0)),
                        currency
                      )}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-emerald-700">
                      {formatCurrency(
                        round2(filteredSupplies.reduce((s, r) => s + r.paidAmountInclVat, 0)),
                        currency
                      )}
                    </td>
                    <td className="py-3 px-4 text-end font-mono-num text-red-700">
                      {formatCurrency(
                        round2(
                          filteredSupplies.reduce((s, r) => s + r.remainingBalanceInclVat, 0)
                        ),
                        currency
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}

          {activeReport === 4 && (
            <div>
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-6 text-xs">
                <span>
                  {t(lang, 'phasePettyCashLimit')}:{' '}
                  <strong className="font-mono-num">
                    {formatCurrency(pettySummary.maxPhaseInclVat, currency)}
                  </strong>
                </span>
                <span>
                  {t(lang, 'issuedAmount')}:{' '}
                  <strong className="font-mono-num">
                    {formatCurrency(pettySummary.totalIssuedInclVat, currency)}
                  </strong>
                </span>
                <span>
                  {t(lang, 'statusCarriedForward')}:{' '}
                  <strong className="font-mono-num text-amber-700">
                    {formatCurrency(pettySummary.totalCarriedForwardInclVat, currency)}
                  </strong>
                </span>
              </div>
              <table className="w-full text-sm text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 text-start">{t(lang, 'date')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'expenseDescription')}</th>
                    <th className="py-3 px-4 text-start">{t(lang, 'expenseCategory')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'amountExclVat')}</th>
                    <th className="py-3 px-4 text-end">{t(lang, 'amountInclVat')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                        {t(lang, 'noData')}
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((e) => (
                      <tr key={e.id}>
                        <td className="py-3 px-4 font-mono-num text-xs">{e.date}</td>
                        <td className="py-3 px-4">{e.description}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{e.category}</td>
                        <td className="py-3 px-4 text-end font-mono-num">
                          {formatCurrency(e.amountExclVat, currency)}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-num font-semibold">
                          {formatCurrency(expenseInclVat(e, vatRate), currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {filteredExpenses.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                      <td colSpan={3} className="py-3 px-4 text-start text-slate-700">
                        {t(lang, 'total')}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-slate-900">
                        {formatCurrency(
                          round2(filteredExpenses.reduce((s, e) => s + e.amountExclVat, 0)),
                          currency
                        )}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num text-teal-800">
                        {formatCurrency(
                          round2(
                            filteredExpenses.reduce(
                              (s, e) => s + expenseInclVat(e, vatRate),
                              0
                            )
                          ),
                          currency
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
