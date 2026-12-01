import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Language } from '../types';
import { formatNumber } from '../utils/calculations';
import { ProjectCashFlow } from '../utils/settlementLedger';

/** Validated together (light surface): CVD ΔE ≥ 10, normal-vision ΔE ≥ 25, contrast ≥ 3:1. */
const C_IN = '#0b8f86';
const C_OUT = '#e2601f';
const C_BAL = '#6a4ce2';
const NEG_ZONE = '#fdecec';
const GRID = '#e2e8f0';
const AXIS_TEXT = '#64748b';

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const W = 960;
const H = 300;
const PAD_T = 18;
const PAD_B = 42;
const AXIS_W = 64;
const EDGE = 10;

function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** Bar rounded (4px) at its data end only, square on the baseline. */
function barPath(x: number, w: number, yBase: number, yTop: number): string {
  const h = yBase - yTop;
  if (h <= 0.5) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${yBase} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + w - r} Q${x + w},${yTop} ${x + w},${yTop + r} V${yBase} Z`;
}

const Box = ({ color }: { color: string }) => (
  <span className="inline-block w-2.5 h-2.5 rounded-[3px]" style={{ background: color }} />
);

/**
 * Monthly cash in and out with the running balance drawn day by day, so a dip inside a month
 * (when the company financed the project itself) is visible even if the month ends positive.
 */
export function CashFlowChart({ lang, flow }: { lang: Language; flow: ProjectCashFlow }) {
  const ar = lang === 'ar';
  const L = (a: string, e: string) => (ar ? a : e);
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const monthName = (key: string, short = false) => {
    const [y, m] = key.split('-').map(Number);
    const name = (ar ? MONTHS_AR : MONTHS_EN)[m - 1];
    return short ? name : `${name} ${y}`;
  };
  const dayName = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return ar ? `${d} ${MONTHS_AR[m - 1]} ${y}` : `${d} ${MONTHS_EN[m - 1]} ${y}`;
  };
  const compact = (v: number) => {
    const a = Math.abs(v);
    if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')}${ar ? ' م' : 'M'}`;
    if (a >= 1e3) return `${Math.round(v / 1e3)}${ar ? ' ألف' : 'K'}`;
    return String(Math.round(v));
  };

  const geo = useMemo(() => {
    const months = flow.months;
    if (months.length === 0) return null;
    const monthStart = (key: string) => Date.parse(`${key}-01T00:00:00Z`);
    const nextMonth = (key: string) => {
      const [y, m] = key.split('-').map(Number);
      return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    };
    const t0 = monthStart(months[0].month);
    const t1 = monthStart(nextMonth(months[months.length - 1].month));
    const plotL = ar ? EDGE : AXIS_W;
    const plotR = ar ? W - AXIS_W : W - EDGE;
    const plotW = plotR - plotL;
    // Time runs with the reading direction
    const x = (t: number) => (ar ? plotR - ((t - t0) / (t1 - t0)) * plotW : plotL + ((t - t0) / (t1 - t0)) * plotW);
    const xDate = (iso: string) => x(Date.parse(`${iso}T12:00:00Z`));

    const values = [
      0,
      ...months.flatMap((m) => [m.inflowInclVat, m.outflowInclVat, m.closingInclVat, m.lowInclVat]),
      ...flow.daily.map((d) => d.balanceInclVat),
    ];
    let vMax = Math.max(...values);
    let vMin = Math.min(...values);
    const step = niceStep((vMax - vMin || 1) / 4);
    vMax = Math.ceil((vMax + step * 0.05) / step) * step;
    vMin = Math.floor(vMin / step) * step;
    if (vMin > 0) vMin = 0;
    const y = (v: number) => PAD_T + ((vMax - v) / (vMax - vMin || 1)) * (H - PAD_T - PAD_B);
    const ticks: number[] = [];
    for (let v = vMin; v <= vMax + step / 2; v += step) ticks.push(Math.round(v));

    const bands = months.map((m) => {
      const a = x(monthStart(m.month));
      const b = x(monthStart(nextMonth(m.month)));
      return { left: Math.min(a, b), right: Math.max(a, b) };
    });

    // Step line of the end-of-day balance
    let d = `M${x(t0)},${y(0)}`;
    for (const p of flow.daily) d += ` H${xDate(p.date)} V${y(p.balanceInclVat)}`;
    d += ` H${x(Math.min(t1, Date.now()))}`;

    return { x, xDate, y, ticks, bands, line: d, plotL, plotR };
  }, [flow, ar]);

  const lastBalance = flow.months.length > 0 ? flow.months[flow.months.length - 1].closingInclVat : 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">{L('التدفق النقدي الشهري', 'Monthly cash flow')}</h2>
          <div className="text-[11px] text-slate-500">{L('حركة نقدية فعلية شاملة ضريبة القيمة المضافة', 'Actual cash movements, incl. VAT')}</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5"><Box color={C_IN} />{L('المقبوضات', 'Cash in')}</span>
          <span className="inline-flex items-center gap-1.5"><Box color={C_OUT} />{L('المدفوعات', 'Cash out')}</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 rounded" style={{ background: C_BAL }} />
            {L('الرصيد النقدي التراكمي', 'Running cash balance')}
          </span>
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
          >
            {asTable ? L('عرض كرسم', 'Show chart') : L('عرض كجدول', 'Show table')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('إجمالي المقبوضات', 'Total cash in')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(flow.totalInInclVat)}</div>
        </div>
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('إجمالي المدفوعات', 'Total cash out')}</div>
          <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{formatNumber(flow.totalOutInclVat)}</div>
        </div>
        <div className="p-3 bg-slate-50 rounded-lg">
          <div className="text-slate-500">{L('الرصيد النقدي للمشروع', 'Project cash balance')}</div>
          <div dir="ltr" className={`mt-1 font-mono-num text-sm font-bold text-end ${lastBalance < 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {formatNumber(lastBalance)}
          </div>
        </div>
      </div>

      {flow.lowest ? (
        <div className="flex items-start gap-2 p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {L(
              `تمويل ذاتي: موّلت الشركة المشروع من حسابها ${flow.negativeDays} يوماً، وأدنى رصيد ${formatNumber(flow.lowest.amountInclVat)} في ${dayName(flow.lowest.date)}.`,
              `Self-financing: the company funded the project for ${flow.negativeDays} day(s); lowest balance ${formatNumber(flow.lowest.amountInclVat)} on ${dayName(flow.lowest.date)}.`
            )}
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs text-emerald-700">
          <CheckCircle2 className="w-4 h-4" />
          {L('لم يحتج المشروع إلى تمويل ذاتي حتى الآن.', 'The project has not needed self-financing so far.')}
        </div>
      )}

      {asTable || !geo ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 text-start">{L('الشهر', 'Month')}</th>
                <th className="py-2 px-3 text-end">{L('المقبوضات', 'Cash in')}</th>
                <th className="py-2 px-3 text-end">{L('المدفوعات', 'Cash out')}</th>
                <th className="py-2 px-3 text-end">{L('الصافي', 'Net')}</th>
                <th className="py-2 px-3 text-end">{L('الرصيد آخر الشهر', 'Month-end balance')}</th>
                <th className="py-2 px-3 text-end">{L('أدنى رصيد خلال الشهر', 'Lowest in month')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono-num">
              {flow.months.map((m) => (
                <tr key={m.month}>
                  <td className="py-2 px-3 font-sans text-slate-800">{monthName(m.month)}</td>
                  <td className="py-2 px-3 text-end">{formatNumber(m.inflowInclVat)}</td>
                  <td className="py-2 px-3 text-end">{formatNumber(m.outflowInclVat)}</td>
                  <td className={`py-2 px-3 text-end ${m.netInclVat < 0 ? 'text-red-700' : ''}`}><span dir="ltr">{formatNumber(m.netInclVat)}</span></td>
                  <td className={`py-2 px-3 text-end font-semibold ${m.closingInclVat < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    <span dir="ltr">{formatNumber(m.closingInclVat)}</span>
                  </td>
                  <td className={`py-2 px-3 text-end ${m.lowInclVat < 0 ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                    <span dir="ltr">{formatNumber(m.lowInclVat)}</span>
                    {m.lowInclVat < 0 ? <span className="font-sans"> {L('(تمويل ذاتي)', '(self-financed)')}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={L('التدفق النقدي الشهري', 'Monthly cash flow')}>
            {/* self-financing zone */}
            {geo.ticks[0] < 0 && (
              <>
                <rect x={geo.plotL} y={geo.y(0)} width={geo.plotR - geo.plotL} height={geo.y(geo.ticks[0]) - geo.y(0)} fill={NEG_ZONE} />
                <text
                  x={ar ? geo.plotR - 6 : geo.plotL + 6}
                  y={geo.y(geo.ticks[0]) - 6}
                  textAnchor="start"
                  fontSize="11"
                  fill="#b91c1c"
                  fontWeight="600"
                >
                  {L('⚠ تمويل ذاتي', '⚠ Self-financing')}
                </text>
              </>
            )}
            {/* grid + y labels */}
            {geo.ticks.map((t) => (
              <g key={t}>
                <line x1={geo.plotL} x2={geo.plotR} y1={geo.y(t)} y2={geo.y(t)} stroke={t === 0 ? '#94a3b8' : GRID} strokeWidth={1} />
                <text
                  x={ar ? W - 4 : geo.plotL - 8}
                  y={geo.y(t) + 4}
                  textAnchor={ar ? 'start' : 'end'}
                  fontSize="11"
                  fill={AXIS_TEXT}
                >
                  {compact(t)}
                </text>
              </g>
            ))}
            {/* hover band */}
            {hover !== null && (
              <rect x={geo.bands[hover].left} y={PAD_T} width={geo.bands[hover].right - geo.bands[hover].left} height={H - PAD_T - PAD_B} fill="#f1f5f9" />
            )}
            {/* bars: cash in and cash out side by side, 2px apart */}
            {flow.months.map((m, i) => {
              const band = geo.bands[i];
              const bw = Math.max(4, (band.right - band.left) * 0.26);
              const mid = (band.left + band.right) / 2;
              const xIn = ar ? mid + 1 : mid - 1 - bw;
              const xOut = ar ? mid - 1 - bw : mid + 1;
              return (
                <g key={m.month}>
                  <path d={barPath(xIn, bw, geo.y(0), geo.y(m.inflowInclVat))} fill={C_IN} />
                  <path d={barPath(xOut, bw, geo.y(0), geo.y(m.outflowInclVat))} fill={C_OUT} />
                </g>
              );
            })}
            {/* running balance (end of day) */}
            <path d={geo.line} fill="none" stroke={C_BAL} strokeWidth={2} strokeLinejoin="round" />
            {flow.lowest && (
              <g>
                <circle cx={geo.xDate(flow.lowest.date)} cy={geo.y(flow.lowest.amountInclVat)} r={5} fill={C_BAL} stroke="#ffffff" strokeWidth={2} />
                <text
                  x={geo.xDate(flow.lowest.date)}
                  y={geo.y(flow.lowest.amountInclVat) + 20}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill="#334155"
                >
                  {L(`أدنى رصيد ${compact(flow.lowest.amountInclVat)}`, `Lowest ${compact(flow.lowest.amountInclVat)}`)}
                </text>
              </g>
            )}
            {/* month labels */}
            {flow.months.map((m, i) => {
              const band = geo.bands[i];
              const mid = (band.left + band.right) / 2;
              const showYear = i === 0 || m.month.endsWith('-01');
              return (
                <g key={`l-${m.month}`}>
                  <text x={mid} y={H - PAD_B + 16} textAnchor="middle" fontSize="11" fill={AXIS_TEXT}>
                    {monthName(m.month, true)}
                  </text>
                  {showYear && (
                    <text x={mid} y={H - PAD_B + 30} textAnchor="middle" fontSize="10" fill={AXIS_TEXT}>
                      {m.month.slice(0, 4)}
                    </text>
                  )}
                </g>
              );
            })}
            {/* hit targets: the whole month column */}
            {flow.months.map((m, i) => (
              <rect
                key={`h-${m.month}`}
                x={geo.bands[i].left}
                y={0}
                width={geo.bands[i].right - geo.bands[i].left}
                height={H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
            ))}
          </svg>
          {hover !== null && (() => {
            const m = flow.months[hover];
            const band = geo.bands[hover];
            const mid = (band.left + band.right) / 2;
            const leftPct = (mid / W) * 100;
            const flip = leftPct > 60;
            return (
              <div
                className="pointer-events-none absolute top-2 z-10 w-56 p-3 text-xs bg-white border border-slate-200 rounded-lg shadow-lg space-y-1"
                style={flip ? { right: `${100 - leftPct + 2}%` } : { left: `${leftPct + 2}%` }}
              >
                <div className="font-bold text-slate-900">{monthName(m.month)}</div>
                {[
                  { c: C_IN, l: L('المقبوضات', 'Cash in'), v: m.inflowInclVat },
                  { c: C_OUT, l: L('المدفوعات', 'Cash out'), v: m.outflowInclVat },
                ].map((r) => (
                  <div key={r.l} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-600"><Box color={r.c} />{r.l}</span>
                    <span dir="ltr" className="font-mono-num text-slate-900">{formatNumber(r.v)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span className="text-slate-600">{L('الصافي', 'Net')}</span>
                  <span dir="ltr" className={`font-mono-num ${m.netInclVat < 0 ? 'text-red-700' : 'text-slate-900'}`}>{formatNumber(m.netInclVat)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <span className="inline-block w-3 h-0.5 rounded" style={{ background: C_BAL }} />
                    {L('الرصيد آخر الشهر', 'Month-end balance')}
                  </span>
                  <span dir="ltr" className={`font-mono-num font-semibold ${m.closingInclVat < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    {formatNumber(m.closingInclVat)}
                  </span>
                </div>
                {m.lowInclVat < m.closingInclVat - 0.005 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">{L('أدنى رصيد خلال الشهر', 'Lowest in month')}</span>
                    <span dir="ltr" className={`font-mono-num ${m.lowInclVat < 0 ? 'text-red-700 font-semibold' : 'text-slate-900'}`}>
                      {formatNumber(m.lowInclVat)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
