import { useState } from 'react';
import { Language } from '../types';
import { formatNumber } from '../utils/calculations';
import { ProjectVatSummary } from '../utils/settlementLedger';

const QUARTERS_AR = ['الربع الأول', 'الربع الثاني', 'الربع الثالث', 'الربع الرابع'];
const QUARTER_MONTHS_AR = ['يناير–مارس', 'أبريل–يونيو', 'يوليو–سبتمبر', 'أكتوبر–ديسمبر'];
const QUARTER_MONTHS_EN = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];

function Line({ label, value, strong, negative }: { label: string; value: number; strong?: boolean; negative?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-1.5 ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
      <span>{label}</span>
      <span className="font-mono-num">{negative && value > 0 ? `(${formatNumber(value)})` : formatNumber(value)}</span>
    </div>
  );
}

/**
 * The project's VAT position on the invoice basis used for the return: output tax on certificates
 * (and on the advance), input tax on purchases, rentals, subcontractor certificates and receipts.
 */
export function VatSummaryCard({ lang, vat }: { lang: Language; vat: ProjectVatSummary }) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const [showPeriods, setShowPeriods] = useState(false);
  const periodName = (p: string) => {
    const [y, q] = p.split('-Q');
    const i = Number(q) - 1;
    return ar ? `${QUARTERS_AR[i]} ${y} (${QUARTER_MONTHS_AR[i]})` : `Q${q} ${y} (${QUARTER_MONTHS_EN[i]})`;
  };
  const refundable = vat.netVat < 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">{L('الملخص الضريبي — ضريبة القيمة المضافة', 'VAT summary')}</h2>
          <div className="text-[11px] text-slate-500">
            {L('حسب تاريخ المستخلص والفاتورة، وهو أساس الإقرار الضريبي', 'By certificate and invoice date, the basis of the VAT return')}
          </div>
        </div>
        {vat.periods.length > 0 && (
          <button
            type="button"
            onClick={() => setShowPeriods((v) => !v)}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
          >
            {showPeriods ? L('إخفاء الفترات الضريبية', 'Hide tax periods') : L('حسب الفترة الضريبية', 'By tax period')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('ضريبة المخرجات (المبيعات)', 'Output VAT (sales)')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(vat.outputVat)}</div>
        </div>
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('ضريبة المدخلات (المشتريات)', 'Input VAT (purchases)')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(vat.inputVat)}</div>
        </div>
        <div className={`p-3 rounded-lg ${refundable ? 'bg-emerald-50' : 'bg-amber-50'}`}>
          <div className={refundable ? 'text-emerald-800' : 'text-amber-800'}>
            {refundable ? L('صافي ضريبة قابلة للاسترداد', 'Net VAT refundable') : L('صافي الضريبة المستحقة للهيئة', 'Net VAT payable')}
          </div>
          <div className={`mt-1 font-mono-num text-sm font-bold ${refundable ? 'text-emerald-800' : 'text-amber-900'}`}>
            {formatNumber(Math.abs(vat.netVat))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-2 text-xs">
        <div className="divide-y divide-slate-100">
          <Line label={L('على المستخلصات', 'On certificates')} value={vat.outputOnCertificates} />
          {vat.outputOnAdvance > 0.005 && <Line label={L('على الدفعة المقدمة عند استلامها', 'On the advance when received')} value={vat.outputOnAdvance} />}
          {vat.outputAdvanceRecovered > 0.005 && (
            <Line label={L('ناقص: المسترد من الدفعة المقدمة في المستخلصات', 'Less: advance recovered in certificates')} value={vat.outputAdvanceRecovered} negative />
          )}
          <Line label={L('ضريبة المخرجات', 'Output VAT')} value={vat.outputVat} strong />
        </div>
        <div className="divide-y divide-slate-100">
          <Line label={L('فواتير الموردين', 'Supplier invoices')} value={vat.inputOnSupplies} />
          {vat.inputOnRentals > 0.005 && <Line label={L('إيجار المعدات', 'Equipment rental')} value={vat.inputOnRentals} />}
          <Line label={L('مستخلصات مقاولي الباطن المسجلين', 'Registered subcontractor certificates')} value={vat.inputOnSubcontractors} />
          {vat.inputOnExpenses > 0.005 && <Line label={L('إيصالات العُهد والمصروفات', 'Expense receipts')} value={vat.inputOnExpenses} />}
          <Line label={L('ضريبة المدخلات', 'Input VAT')} value={vat.inputVat} strong />
        </div>
      </div>

      {showPeriods && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 text-start">{L('الفترة الضريبية', 'Tax period')}</th>
                <th className="py-2 px-3 text-end">{L('ضريبة المخرجات', 'Output VAT')}</th>
                <th className="py-2 px-3 text-end">{L('ضريبة المدخلات', 'Input VAT')}</th>
                <th className="py-2 px-3 text-end">{L('الصافي', 'Net')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono-num">
              {vat.periods.map((p) => (
                <tr key={p.period}>
                  <td className="py-2 px-3 font-sans text-slate-800">{periodName(p.period)}</td>
                  <td className="py-2 px-3 text-end">{formatNumber(p.outputVat)}</td>
                  <td className="py-2 px-3 text-end">{formatNumber(p.inputVat)}</td>
                  <td className={`py-2 px-3 text-end font-semibold ${p.netVat < 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {p.netVat < 0 ? `(${formatNumber(-p.netVat)})` : formatNumber(p.netVat)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="text-[11px] text-slate-500 leading-relaxed">
        {L(
          'هذا ما يخص المشروع وحده؛ إقرار الشركة يجمع كل مشاريعها ومصروفاتها العامة. مقاولو الباطن الأفراد وغير المسجلين في الضريبة لا تُحتسب عليهم ضريبة مدخلات.',
          'This covers this project only; the company return adds all projects and overheads. Individual and non-registered subcontractors carry no input VAT.'
        )}
      </div>
    </div>
  );
}
