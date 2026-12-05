import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Language, VatRemittance } from '../types';
import { formatNumber, round2 } from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { ProjectVatSummary } from '../utils/settlementLedger';
import { NumberInput } from './ui/NumberInput';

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
 * (and on the advance), input tax on purchases, rentals, subcontractor certificates and receipts,
 * plus quarterly remittances paid to ZATCA.
 */
export function VatSummaryCard({
  lang,
  vat,
  remittances = [],
  onAddRemittance,
  onDeleteRemittance,
}: {
  lang: Language;
  vat: ProjectVatSummary;
  remittances?: VatRemittance[];
  onAddRemittance?: (payload: Omit<VatRemittance, 'id'>) => void;
  onDeleteRemittance?: (id: string) => void;
}) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const [showPeriods, setShowPeriods] = useState(remittances.length > 0);
  const [addingPeriod, setAddingPeriod] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(todayLocal());
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');

  const periodName = (p: string) => {
    const [y, q] = p.split('-Q');
    const i = Number(q) - 1;
    return ar ? `${QUARTERS_AR[i]} ${y} (${QUARTER_MONTHS_AR[i]})` : `Q${q} ${y} (${QUARTER_MONTHS_EN[i]})`;
  };
  const remaining = vat.netRemainingVat;
  const settledAll = Math.abs(remaining) < 0.01 && Math.abs(vat.netVat) > 0.01;
  const refundable = remaining < -0.01;

  const openPayForm = (period: string, suggested: number) => {
    setShowPeriods(true);
    setAddingPeriod(period);
    setPayDate(todayLocal());
    setPayAmount(String(round2(suggested)));
    setPayRef('');
  };

  const submitPay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingPeriod || !onAddRemittance) return;
    const amt = round2(Number(payAmount) || 0);
    if (Math.abs(amt) < 0.01) return;
    onAddRemittance({
      period: addingPeriod,
      date: payDate || todayLocal(),
      amount: amt,
      reference: payRef.trim() || undefined,
    });
    setAddingPeriod(null);
    setPayAmount('');
    setPayRef('');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="t-section">{L('الملخص الضريبي — ضريبة القيمة المضافة', 'VAT summary')}</h2>
          <div className="text-[11px] text-slate-500">
            {L('على أساس الاستحقاق مع تتبع سداد الإقرارات الربع سنوية', 'Accrual basis with quarterly ZATCA remittances')}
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

      <div className={`grid grid-cols-1 ${vat.totalRemittedVat !== 0 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3 text-xs`}>
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('ضريبة المخرجات (المبيعات)', 'Output VAT (sales)')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(vat.outputVat)}</div>
        </div>
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('ضريبة المدخلات (المشتريات)', 'Input VAT (purchases)')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(vat.inputVat)}</div>
        </div>
        {vat.totalRemittedVat !== 0 && (
          <div className="p-3 bg-slate-50 rounded-lg">
            <div className="text-slate-500">{L('المسدّد للهيئة', 'Remitted to ZATCA')}</div>
            <div className="mt-1 font-mono-num text-sm font-bold text-emerald-700">{formatNumber(vat.totalRemittedVat)}</div>
          </div>
        )}
        <div className={`p-3 rounded-lg ${settledAll || refundable ? 'bg-emerald-50' : 'bg-amber-50'}`}>
          <div className={settledAll || refundable ? 'text-emerald-800' : 'text-amber-800'}>
            {settledAll
              ? L('الضريبة مسدّدة بالكامل للهيئة', 'VAT settled with ZATCA')
              : refundable
              ? L('صافي ضريبة قابلة للاسترداد', 'Net VAT refundable')
              : L('المتبقي المستحق للهيئة', 'Remaining VAT payable')}
          </div>
          <div className={`mt-1 font-mono-num text-sm font-bold inline-flex items-center gap-1.5 ${settledAll || refundable ? 'text-emerald-800' : 'text-amber-900'}`}>
            {settledAll && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {formatNumber(Math.abs(remaining))}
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
          <Line label={L('مستخلصات مقاولي الباطن', 'Subcontractor certificates')} value={vat.inputOnSubcontractors} />
          {vat.inputOnExpenses > 0.005 && <Line label={L('إيصالات العُهد والمصروفات', 'Expense receipts')} value={vat.inputOnExpenses} />}
          <Line label={L('ضريبة المدخلات', 'Input VAT')} value={vat.inputVat} strong />
        </div>
      </div>

      {showPeriods && (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-3 text-start">{L('الفترة الضريبية', 'Tax period')}</th>
                  <th className="py-2 px-3 text-end">{L('ضريبة المخرجات', 'Output VAT')}</th>
                  <th className="py-2 px-3 text-end">{L('ضريبة المدخلات', 'Input VAT')}</th>
                  <th className="py-2 px-3 text-end">{L('الصافي', 'Net')}</th>
                  <th className="py-2 px-3 text-end">{L('المسدّد للهيئة', 'Remitted')}</th>
                  <th className="py-2 px-3 text-end">{L('المتبقي', 'Remaining')}</th>
                  {onAddRemittance && <th className="py-2 px-3 text-end">{L('إجراء', 'Action')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono-num">
                {(() => {
                  let creditCarry = 0; // positive number representing carried-forward input VAT credit
                  return vat.periods.map((p) => {
                    const paid = vat.remittedByPeriod[p.period] ?? 0;
                    const carryApplied = creditCarry;
                    const adjustedNet = round2(p.netVat - carryApplied);
                    const rem = round2(adjustedNet - paid);
                    if (rem < -0.01) {
                      creditCarry = round2(-rem);
                    } else {
                      creditCarry = 0;
                    }
                    const isPaid = Math.abs(rem) < 0.01;
                    const isCreditCarried = rem < -0.01;
                    return (
                      <tr key={p.period}>
                        <td className="py-2 px-3 font-sans text-slate-800">
                          <div>{periodName(p.period)}</div>
                          {carryApplied > 0.01 && (
                            <div className="text-[10.5px] text-emerald-700">
                              {L(
                                `خُصم رصيد دائن مرحّل: ${formatNumber(carryApplied)}`,
                                `Credit carried forward applied: ${formatNumber(carryApplied)}`
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-end">{formatNumber(p.outputVat)}</td>
                        <td className="py-2 px-3 text-end">{formatNumber(p.inputVat)}</td>
                        <td className={`py-2 px-3 text-end font-semibold ${p.netVat < 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {p.netVat < 0 ? `(${formatNumber(-p.netVat)})` : formatNumber(p.netVat)}
                        </td>
                        <td className="py-2 px-3 text-end text-emerald-700">
                          {paid !== 0 ? formatNumber(paid) : '—'}
                        </td>
                        <td className={`py-2 px-3 text-end font-semibold ${isPaid || isCreditCarried ? 'text-emerald-700' : 'text-amber-800'}`}>
                          {isPaid
                            ? L('مسدّد', 'Settled')
                            : isCreditCarried
                            ? L(`دائن مرحّل (${formatNumber(-rem)})`, `Credit carry (${formatNumber(-rem)})`)
                            : formatNumber(rem)}
                        </td>
                        {onAddRemittance && (
                          <td className="py-2 px-3 text-end font-sans">
                            {rem > 0.01 && (
                              <button
                                type="button"
                                onClick={() => openPayForm(p.period, rem)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900"
                              >
                                <Plus className="w-3 h-3" />
                                {L('تسجيل سداد', 'Record payment')}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>

          {addingPeriod && onAddRemittance && (
            <form onSubmit={submitPay} className="p-3 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {L(`سداد الفترة (${addingPeriod})`, `Remittance (${addingPeriod})`)}
                </label>
                <NumberInput
                  step="any"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-2.5 py-1.5 font-mono-num border border-slate-300 rounded-md bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{L('تاريخ السداد', 'Payment date')}</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono-num border border-slate-300 rounded-md bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{L('رقم فاتورة سداد / مرجع', 'SADAD / Ref')}</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder={L('اختياري', 'Optional')}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setAddingPeriod(null)}
                  className="px-3 py-1.5 font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
                >
                  {L('إلغاء', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md"
                >
                  {L('حفظ السداد', 'Save')}
                </button>
              </div>
            </form>
          )}

          {remittances.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {L('سجل دفعات سداد الهيئة', 'Recorded ZATCA remittances')}
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {remittances.map((r) => (
                  <div key={r.id} className="py-1.5 flex items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-2 text-slate-700">
                      <span className="font-mono-num font-semibold text-slate-900">{r.period}</span>
                      <span className="font-mono-num text-slate-500">{r.date}</span>
                      {r.reference && <span className="font-mono-num text-slate-500">· {r.reference}</span>}
                      {r.note && <span className="text-slate-500">· {r.note}</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num font-semibold text-emerald-700">{formatNumber(r.amount)}</span>
                      {onDeleteRemittance && (
                        <button
                          type="button"
                          onClick={() => onDeleteRemittance(r.id)}
                          className="p-1 text-slate-400 hover:text-red-700"
                          title={L('حذف الدفعة', 'Delete remittance')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

