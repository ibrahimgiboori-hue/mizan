import { ClipboardList, FilePlus2, PackageCheck, Pencil, Plus, Printer, Trash2, XCircle } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  Language,
  PartnerProfile,
  ProcurementLine,
  ProcurementOrder,
  ProcurementRequest,
  ProjectState,
} from '../types';
import {
  exclFromIncl,
  formatCurrency,
  formatNumber,
  formatUnitPrice,
  inclUnitPrice,
  lineAmounts,
  round2,
  VAT_RATE_DEFAULT,
} from '../utils/calculations';
import { todayLocal } from '../utils/date';
import {
  linesValue,
  ProcurementPosition,
  ProcurementStage,
  revisionChanges,
  suggestedRequestQty,
} from '../utils/procurement';
import { dateProblem } from '../utils/workflowRules';
import { PartnerPicker } from './PartnerPicker';
import {
  DetailsViewHeader,
  FocusedEntryView,
  HeaderAction,
  INPUT_CLS,
  LABEL_CLS,
  LedgerStatStrip,
  SlideDrawer,
} from './ui/ArchitecturalKit';
import { FieldError, TD, TH } from './ui/DataBits';
import { useFeedback } from './ui/Feedback';
import { NumberInput } from './ui/NumberInput';

const fmtQty = (n: number) => formatNumber(n, Number.isInteger(round2(n)) ? 0 : 2);

const STAGE_STYLE: Record<ProcurementStage, string> = {
  rfq: 'text-amber-800 bg-amber-50 border-amber-200',
  ordered: 'text-teal-800 bg-teal-50 border-teal-200',
  partial: 'text-violet-800 bg-violet-50 border-violet-200',
  received: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  closed: 'text-slate-700 bg-slate-100 border-slate-200',
  cancelled: 'text-slate-500 bg-slate-50 border-slate-200',
};

export function stageLabel(p: ProcurementPosition, lang: Language): string {
  const ar = lang === 'ar';
  switch (p.stage) {
    case 'rfq':
      return p.request.revision > 0
        ? ar
          ? `عرض سعر · تعديل ${p.request.revision}`
          : `Quotation · rev. ${p.request.revision}`
        : ar
        ? 'عرض سعر'
        : 'Quotation';
    case 'ordered':
      return ar ? 'أمر شراء · لم يُستلم' : 'Order · not received';
    case 'partial':
      return ar ? `أمر شراء · مستلم ${p.receivedPct.toFixed(0)}%` : `Order · ${p.receivedPct.toFixed(0)}% received`;
    case 'received':
      return ar ? 'مكتمل' : 'Complete';
    case 'closed':
      return ar ? 'أُغلق جزئياً' : 'Closed short';
    case 'cancelled':
      return ar ? 'ملغى' : 'Cancelled';
  }
}

function StageBadge({ p, lang }: { p: ProcurementPosition; lang: Language }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border rounded-md whitespace-nowrap ${STAGE_STYLE[p.stage]}`}>
      {stageLabel(p, lang)}
    </span>
  );
}

/** Materials that can be requested: those of supply items. */
function useMaterialOptions(state: ProjectState) {
  return useMemo(() => {
    const laborProject = state.projectInfo.projectMode === 'Labor Only';
    return state.materialRecipes
      .map((m) => ({ m, b: state.boqItems.find((b) => b.id === m.boqItemId) }))
      .filter((x) => x.b && !laborProject && x.b.scopeType !== 'Labor Only')
      .map((x) => ({
        id: x.m.id,
        boqItemId: x.m.boqItemId,
        label: `${x.b!.itemCode} — ${x.m.materialName} (${x.m.unit})`,
        unit: x.m.unit,
        /** Approved price incl. VAT, as typed in the editor */
        approvedPrice: inclUnitPrice(x.m.approvedUnitPriceExclVat, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT),
        supplier: x.m.assignedSupplierName || x.b!.primarySupplierName || '',
      }));
  }, [state.materialRecipes, state.boqItems, state.projectInfo.projectMode, state.projectInfo.vatRate]);
}

// =====================================================================
// LIST — requests and orders, each row offering its next step
// =====================================================================

export function ProcurementList({
  lang,
  state,
  positions,
  onOpen,
  onNew,
  onAward,
  onReceive,
}: {
  lang: Language;
  state: ProjectState;
  positions: ProcurementPosition[];
  onOpen: (id: string) => void;
  onNew: () => void;
  onAward: (id: string) => void;
  onReceive: (id: string) => void;
}) {
  const ar = lang === 'ar';
  const currency = state.projectInfo.currency || 'SAR';
  if (positions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-10 text-center space-y-3">
        <p className="text-sm text-slate-600">{ar ? 'لا توجد مشتريات بعد.' : 'No supply requests yet.'}</p>
        <button
          type="button"
          onClick={onNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
        >
          <Plus className="w-4 h-4" />
          {ar ? 'طلب عرض سعر جديد' : 'New request for quotation'}
        </button>
      </div>
    );
  }
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-start border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className={`${TH} text-start`}>{ar ? 'الرقم' : 'No.'}</th>
              <th className={`${TH} text-start`}>{ar ? 'التاريخ' : 'Date'}</th>
              <th className={`${TH} text-start`}>{ar ? 'المواد' : 'Materials'}</th>
              <th className={`${TH} text-start`}>{ar ? 'المورد' : 'Supplier'}</th>
              <th className={`${TH} text-end`}>{ar ? 'القيمة' : 'Value incl. VAT'}</th>
              <th className={`${TH} text-start`}>{ar ? 'الحالة' : 'Status'}</th>
              <th className={`${TH} text-end no-print`}>{ar ? 'الخطوة التالية' : 'Next step'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {positions.map((p) => {
              const r = p.request;
              const first = p.lines[0];
              const supplierText = r.order
                ? r.order.supplierName
                : r.sentTo.length
                ? [...new Set(r.sentTo.map((x) => x.supplierName))].join('، ')
                : ar
                ? 'لم يُرسل بعد'
                : 'Not sent yet';
              return (
                <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer hover:bg-slate-50/70">
                  <td className={`${TD} whitespace-nowrap`}>
                    <div className="font-mono-num font-semibold text-slate-900">{r.order?.orderNo ?? r.requestNo}</div>
                    {r.order && <div className="font-mono-num text-[11px] text-slate-500">{r.requestNo}</div>}
                  </td>
                  <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{r.order?.date ?? r.date}</td>
                  <td className={`${TD} min-w-[180px]`}>
                    <div className="font-medium text-slate-900 leading-snug">{first?.materialName ?? '—'}</div>
                    {p.lines.length > 1 && (
                      <div className="text-xs text-slate-500">
                        {ar
                          ? p.lines.length === 2
                            ? 'ومادة أخرى'
                            : p.lines.length === 3
                            ? 'ومادتان أخريان'
                            : `و${p.lines.length - 1} مواد أخرى`
                          : `+${p.lines.length - 1} more`}
                      </div>
                    )}
                  </td>
                  <td className={`${TD} min-w-[150px] max-w-[240px] ${r.order ? 'text-slate-900 font-medium' : 'text-slate-500 text-xs'}`}>
                    {supplierText}
                  </td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                    {p.hasPrices ? formatCurrency(p.valueInclVat, currency) : '—'}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    <StageBadge p={p} lang={lang} />
                    {p.awaitingReplacementQty > 0.0005 && (
                      <div className="mt-1 text-[11px] font-semibold text-red-700">{ar ? 'بانتظار استبدال تالف' : 'Awaiting replacement'}</div>
                    )}
                  </td>
                  <td className={`${TD} text-end whitespace-nowrap no-print`} onClick={(e) => e.stopPropagation()}>
                    {p.stage === 'rfq' ? (
                      <button
                        type="button"
                        onClick={() => onAward(r.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        {ar ? 'إصدار أمر شراء' : 'Issue order'}
                      </button>
                    ) : p.stage === 'ordered' || p.stage === 'partial' ? (
                      <button
                        type="button"
                        onClick={() => onReceive(r.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        {ar ? 'تسجيل استلام' : 'Record receipt'}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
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

// =====================================================================
// LINE EDITOR (shared by the request and the order)
// =====================================================================

/** Prices in the editor are VAT-inclusive (as agreed); lines store the net price. */
type DraftLine = { id: string; materialId: string; qty: string; specs: string; price: string };

const toDraft = (l: ProcurementLine, vat: number): DraftLine => ({
  id: l.id,
  materialId: l.materialId,
  qty: l.qty ? String(l.qty) : '',
  specs: l.specs ?? '',
  price: l.unitPriceExclVat ? String(inclUnitPrice(l.unitPriceExclVat, vat)) : '',
});

function LinesEditor({
  lang,
  state,
  lines,
  onChange,
  showPrices,
  fixedMaterials = false,
  priceRequired = false,
}: {
  lang: Language;
  state: ProjectState;
  lines: DraftLine[];
  onChange: (next: DraftLine[]) => void;
  showPrices: boolean;
  fixedMaterials?: boolean;
  priceRequired?: boolean;
}) {
  const ar = lang === 'ar';
  const options = useMaterialOptions(state);
  const currency = state.projectInfo.currency || 'SAR';
  // A request lists every material with its remaining need: tick what goes to this supplier.
  // An order keeps the request's materials and only its quantities and prices change.
  const rows = fixedMaterials
    ? lines.map((l) => ({ opt: options.find((o) => o.id === l.materialId), line: l as DraftLine | undefined, id: l.materialId }))
    : options.map((o) => ({ opt: o, line: lines.find((l) => l.materialId === o.id), id: o.id }));
  const freshLine = (o: (typeof options)[number]): DraftLine => {
    const q = suggestedRequestQty(state, o.id);
    return { id: `ln-${Date.now()}-${o.id}`, materialId: o.id, qty: q > 0 ? String(q) : '', specs: '', price: o.approvedPrice > 0 ? String(o.approvedPrice) : '' };
  };
  const setLine = (materialId: string, p: Partial<DraftLine> | null) => {
    const exists = lines.some((l) => l.materialId === materialId);
    if (p === null) return onChange(lines.filter((l) => l.materialId !== materialId));
    if (exists) return onChange(lines.map((l) => (l.materialId === materialId ? { ...l, ...p } : l)));
    const o = options.find((x) => x.id === materialId);
    if (o) onChange([...lines, { ...freshLine(o), ...p }]);
  };
  const selectable = rows.filter((r) => r.opt);
  const allOn = !fixedMaterials && selectable.length > 0 && selectable.every((r) => r.line);
  const TH = 'py-2 px-2.5 text-xs font-semibold text-slate-600 whitespace-nowrap';
  const CELL = 'w-full px-2 py-1.5 text-sm bg-white border border-slate-300 rounded-md';

  return (
    <div className="border border-slate-200 rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200">
            {!fixedMaterials && (
              <th className={`${TH} w-9 text-center`}>
                <input
                  type="checkbox"
                  aria-label={ar ? 'تحديد الكل' : 'Select all'}
                  checked={allOn}
                  onChange={() => onChange(allOn ? [] : selectable.map((r) => r.line ?? freshLine(r.opt!)))}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
              </th>
            )}
            <th className={`${TH} text-start`}>{ar ? 'المادة' : 'Material'}</th>
            {!fixedMaterials && <th className={`${TH} text-end`}>{ar ? 'المتبقي' : 'Still needed'}</th>}
            <th className={`${TH} text-end`}>{ar ? 'الكمية' : 'Qty'}</th>
            {showPrices && <th className={`${TH} text-end`}>{ar ? 'سعر الوحدة' : 'Unit price'}</th>}
            <th className={`${TH} text-start`}>{ar ? 'المواصفات' : 'Specifications'}</th>
            {showPrices && <th className={`${TH} text-end`}>{ar ? 'الإجمالي' : 'Total'}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(({ opt, line, id }) => {
            const on = Boolean(line);
            const need = opt ? suggestedRequestQty(state, opt.id) : 0;
            const qty = Number(line?.qty) || 0;
            const price = Number(line?.price) || 0;
            const shownQty = line ? line.qty : need > 0 ? String(need) : '';
            return (
              <tr key={id} className={on || fixedMaterials ? '' : 'text-slate-500'}>
                {!fixedMaterials && (
                  <td className="py-2 px-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={opt?.label}
                      checked={on}
                      onChange={() => setLine(id, on ? null : {})}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                  </td>
                )}
                <td className="py-2 px-2.5 min-w-[200px]">
                  <button type="button" disabled={fixedMaterials} onClick={() => setLine(id, on ? null : {})} className="text-start">
                    <span className={`font-medium ${on || fixedMaterials ? 'text-slate-900' : ''}`}>{opt?.label ?? '—'}</span>
                  </button>
                </td>
                {!fixedMaterials && (
                  <td className="py-2 px-2.5 text-end font-mono-num whitespace-nowrap">
                    {need > 0 ? fmtQty(need) : <span className="text-emerald-700">{ar ? 'مغطى' : 'Covered'}</span>}
                  </td>
                )}
                <td className="py-2 px-2.5 w-28">
                  <NumberInput
                    aria-label={ar ? 'الكمية' : 'Qty'}
                    value={shownQty}
                    onChange={(e) => setLine(id, { qty: e.target.value })}
                    className={`${CELL} font-mono-num`}
                  />
                </td>
                {showPrices && (
                  <td className="py-2 px-2.5 w-28">
                    <NumberInput
                      aria-label={ar ? 'سعر الوحدة' : 'Unit price'}
                      required={priceRequired}
                      value={line?.price ?? (opt && opt.approvedPrice > 0 ? String(opt.approvedPrice) : '')}
                      onChange={(e) => setLine(id, { price: e.target.value })}
                      className={`${CELL} font-mono-num`}
                    />
                  </td>
                )}
                <td className="py-2 px-2.5 min-w-[160px]">
                  <input
                    type="text"
                    aria-label={ar ? 'المواصفات' : 'Specifications'}
                    value={line?.specs ?? ''}
                    onChange={(e) => setLine(id, { specs: e.target.value })}
                    className={CELL}
                  />
                </td>
                {showPrices && (
                  <td className="py-2 px-2.5 text-end font-mono-num text-xs whitespace-nowrap">
                    {on && qty > 0 && price > 0 ? formatCurrency(round2(qty * price), currency) : ''}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function draftToLines(state: ProjectState, drafts: DraftLine[], keepPrices: boolean): ProcurementLine[] {
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  return drafts
    .filter((d) => (Number(d.qty) || 0) > 0)
    .map((d) => {
      const mat = state.materialRecipes.find((m) => m.id === d.materialId);
      const price = Number(d.price) || 0;
      return {
        id: d.id,
        boqItemId: mat?.boqItemId ?? '',
        materialId: d.materialId,
        qty: round2(Number(d.qty) || 0),
        specs: d.specs.trim(),
        unitPriceExclVat: keepPrices && price > 0 ? exclFromIncl(price, vat) : undefined,
      };
    });
}

// =====================================================================
// REQUEST FOR QUOTATION — new, or a negotiation revision (same number)
// =====================================================================

export function RequestForm({
  lang,
  state,
  request,
  prefillMaterialId,
  onSave,
  onBack,
}: {
  lang: Language;
  state: ProjectState;
  request?: ProcurementRequest;
  prefillMaterialId?: string;
  onSave: (req: ProcurementRequest) => void;
  onBack: () => void;
}) {
  const ar = lang === 'ar';
  const options = useMaterialOptions(state);
  const [date, setDate] = useState(todayLocal());
  const [withPrices, setWithPrices] = useState(request?.withPrices ?? false);
  const [notes, setNotes] = useState(request?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<DraftLine[]>(() => {
    if (request) return request.lines.map((l) => toDraft(l, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT));
    const start = options.find((o) => o.id === prefillMaterialId);
    if (!start) return [];
    const q = suggestedRequestQty(state, start.id);
    return [
      {
        id: `ln-${Date.now()}`,
        materialId: start.id,
        qty: q > 0 ? String(q) : '',
        specs: '',
        price: start.approvedPrice > 0 ? String(start.approvedPrice) : '',
      },
    ];
  });

  const finalLines = draftToLines(state, lines, withPrices);
  const changes = request ? revisionChanges(state, request.lines, finalLines, lang) : [];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (finalLines.length === 0) {
      setError(ar ? 'حدد مادة واحدة على الأقل.' : 'Tick at least one material.');
      return;
    }
    const dErr = dateProblem(state, date, lang, request ? { date: request.date, labelAr: 'تاريخ آخر تعديل للطلب', labelEn: 'the last revision' } : undefined);
    if (dErr) {
      setError(dErr);
      return;
    }
    if (request && changes.length === 0 && withPrices === request.withPrices && notes.trim() === request.notes.trim()) {
      setError(ar ? 'لم يتغير شيء في الطلب.' : 'Nothing changed in the request.');
      return;
    }
    onSave({
      id: request?.id ?? `rfq-${Date.now()}`,
      requestNo: request?.requestNo ?? '',
      date,
      revision: request?.revision ?? 0,
      lines: finalLines,
      withPrices,
      notes: notes.trim(),
      history: request?.history ?? [],
      sentTo: request?.sentTo ?? [],
    });
  };

  return (
    <FocusedEntryView
      lang={lang}
      isEdit={Boolean(request)}
      title={request ? (ar ? `تعديل الطلب ${request.requestNo}` : `Revise ${request.requestNo}`) : ar ? 'طلب عرض سعر جديد' : 'New request for quotation'}
      subtitle={request ? (ar ? `التعديل ${request.revision + 1} · الرقم ثابت` : `Revision ${request.revision + 1} · same number`) : undefined}
      onBack={onBack}
    >
      <form onSubmit={submit} className="p-6 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>{request ? (ar ? 'تاريخ التعديل' : 'Revision date') : ar ? 'تاريخ الطلب' : 'Request date'}</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer sm:pt-6">
            <input
              type="checkbox"
              checked={withPrices}
              onChange={(e) => setWithPrices(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>{ar ? 'إظهار الأسعار' : 'Show unit prices on the request'}</span>
          </label>
        </div>

        {options.length === 0 ? (
          <p className="text-sm text-slate-600">{ar ? 'لا توجد مواد في بنود التوريد.' : 'No materials on supply items.'}</p>
        ) : (
          <LinesEditor lang={lang} state={state} lines={lines} onChange={setLines} showPrices={withPrices} />
        )}

        <div>
          <label className={LABEL_CLS}>{ar ? 'ملاحظات' : 'Notes on the request'}</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={INPUT_CLS}
          />
        </div>

        {request && changes.length > 0 && (
          <div className="text-xs text-slate-600 space-y-0.5">
            <div className="font-semibold text-slate-700">{ar ? 'ما سيتغير:' : 'Changes:'}</div>
            {changes.map((c) => (
              <div key={c}>{c}</div>
            ))}
          </div>
        )}

        <FieldError message={error} />

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {withPrices && linesValue(finalLines, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT).incl > 0 && (
              <>
                {ar ? 'القيمة' : 'Value incl. VAT'}:{' '}
                <span className="font-mono-num font-bold text-slate-900">
                  {formatCurrency(linesValue(finalLines, state.projectInfo.vatRate ?? VAT_RATE_DEFAULT).incl, state.projectInfo.currency || 'SAR')}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={onBack} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {request ? (ar ? 'حفظ التعديل' : 'Save revision') : ar ? 'حفظ الطلب' : 'Save request'}
            </button>
          </div>
        </div>
      </form>
    </FocusedEntryView>
  );
}

// =====================================================================
// AWARD → SUPPLY ORDER (one supplier, final quantities and prices)
// =====================================================================

export function OrderForm({
  lang,
  state,
  request,
  onIssue,
  onBack,
  onSavePartner,
}: {
  lang: Language;
  state: ProjectState;
  request: ProcurementRequest;
  onIssue: (order: Omit<ProcurementOrder, 'orderNo'>) => void;
  onBack: () => void;
  onSavePartner: (p: PartnerProfile) => void;
}) {
  const ar = lang === 'ar';
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const currency = state.projectInfo.currency || 'SAR';
  const lastSent = [...request.sentTo].reverse().find((x) => x.revision === request.revision) ?? request.sentTo[request.sentTo.length - 1];
  const [supplier, setSupplier] = useState(lastSent?.supplierName ?? '');
  const [date, setDate] = useState(todayLocal());
  const [terms, setTerms] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<DraftLine[]>(() =>
    request.lines.map((l) => {
      const mat = state.materialRecipes.find((m) => m.id === l.materialId);
      const d = toDraft(l, vat);
      return { ...d, price: d.price || (mat && mat.approvedUnitPriceExclVat > 0 ? String(inclUnitPrice(mat.approvedUnitPriceExclVat, vat)) : '') };
    })
  );
  const finalLines = draftToLines(state, lines, true);
  const value = linesValue(finalLines, vat);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supplier.trim()) {
      setError(ar ? 'اختر المورد الذي تم الاتفاق معه.' : 'Choose the awarded supplier.');
      return;
    }
    if (finalLines.length === 0) {
      setError(ar ? 'أدخل الكميات المتفق عليها.' : 'Enter the agreed quantities.');
      return;
    }
    const noPrice = finalLines.find((l) => !(l.unitPriceExclVat && l.unitPriceExclVat > 0));
    if (noPrice) {
      const name = state.materialRecipes.find((m) => m.id === noPrice.materialId)?.materialName ?? '';
      setError(ar ? `أدخل سعر الوحدة المتفق عليه لـ ${name}.` : `Enter the agreed unit price for ${name}.`);
      return;
    }
    const dErr = dateProblem(state, date, lang, { date: request.date, labelAr: 'تاريخ الطلب', labelEn: 'the request date' });
    if (dErr) {
      setError(dErr);
      return;
    }
    onIssue({ date, supplierName: supplier.trim(), lines: finalLines, terms: terms.trim() });
  };

  return (
    <FocusedEntryView
      lang={lang}
      title={ar ? 'إصدار أمر شراء' : 'Issue purchase order'}
      subtitle={ar ? `بناءً على الطلب ${request.requestNo}${request.revision ? ` · التعديل ${request.revision}` : ''}` : `From ${request.requestNo}`}
      onBack={onBack}
    >
      <form onSubmit={submit} className="p-6 space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>{ar ? 'المورد' : 'Awarded supplier'}</label>
            <PartnerPicker state={state} lang={lang} role="supplier" value={supplier} onChange={setSupplier} onSavePartner={onSavePartner} required />
          </div>
          <div>
            <label className={LABEL_CLS}>{ar ? 'تاريخ أمر الشراء' : 'Order date'}</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
          </div>
        </div>

        <LinesEditor lang={lang} state={state} lines={lines} onChange={setLines} showPrices fixedMaterials priceRequired />

        <div>
          <label className={LABEL_CLS}>{ar ? 'شروط التوريد والدفع' : 'Delivery and payment terms'}</label>
          <input
            type="text"
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            className={INPUT_CLS}
          />
        </div>

        <FieldError message={error} />

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {ar ? 'قيمة الأمر' : 'Order value incl. VAT'}:{' '}
            <span className="font-mono-num font-bold text-slate-900">{formatCurrency(value.incl, currency)}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={onBack} className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg">
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {ar ? 'إصدار وطباعة' : 'Issue and print'}
            </button>
          </div>
        </div>
      </form>
    </FocusedEntryView>
  );
}

// =====================================================================
// DETAILS — one request / order with its history and receipts
// =====================================================================

export function ProcurementDetails({
  lang,
  state,
  position,
  printOpenInitially = false,
  onBack,
  onRevise,
  onAward,
  onReceive,
  onPrintRequest,
  onPrintOrder,
  onCloseOrder,
  onCancelOrder,
  onDelete,
  onSavePartner,
}: {
  lang: Language;
  state: ProjectState;
  position: ProcurementPosition;
  printOpenInitially?: boolean;
  onBack: () => void;
  onRevise: () => void;
  onAward: () => void;
  onReceive: (lineId?: string) => void;
  onPrintRequest: (supplierName: string) => void;
  onPrintOrder: () => void;
  onCloseOrder: (date: string, note: string) => void;
  onCancelOrder: () => void;
  onDelete: () => void;
  onSavePartner: (p: PartnerProfile) => void;
}) {
  const ar = lang === 'ar';
  const { confirm } = useFeedback();
  const currency = state.projectInfo.currency || 'SAR';
  const vatD = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const r = position.request;
  const order = r.order;
  const isOpenOrder = position.stage === 'ordered' || position.stage === 'partial';
  const receipts = state.supplyDeliveries
    .filter((d) => d.orderId === r.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const [printOpen, setPrintOpen] = useState(printOpenInitially);

  const askClose = async () => {
    let note = '';
    let chosen = todayLocal();
    const remaining = position.lines.filter((l) => l.remainingQty > 0.0005);
    const ok = await confirm({
      title: ar ? `إغلاق أمر الشراء ${order?.orderNo}؟` : `Close order ${order?.orderNo}?`,
      message: (
        <div className="space-y-3">
          <p>
            {ar ? 'لن يُنتظر توريد الكميات المتبقية:' : 'The remaining quantities will no longer be expected:'}{' '}
            {remaining.map((l) => `${l.materialName} ${fmtQty(l.remainingQty)} ${l.unit}`).join('، ')}
          </p>
          <label className="block">
            <span className={LABEL_CLS}>{ar ? 'تاريخ الإغلاق' : 'Closing date'}</span>
            <input type="date" defaultValue={chosen} max={todayLocal()} onChange={(e) => (chosen = e.target.value)} className={`${INPUT_CLS} font-mono-num`} />
          </label>
          <label className="block">
            <span className={LABEL_CLS}>{ar ? 'السبب' : 'Reason'}</span>
            <input type="text" onChange={(e) => (note = e.target.value)} className={INPUT_CLS} />
          </label>
        </div>
      ),
      confirmLabel: ar ? 'إغلاق الأمر' : 'Close order',
    });
    if (ok) onCloseOrder(chosen, note.trim());
  };

  const actions = (
    <>
      {position.stage === 'rfq' && (
        <>
          {/* Request steps in order: send to suppliers, revise while negotiating, then issue the order */}
          <HeaderAction
            icon={Printer}
            tone={r.sentTo.length === 0 ? 'primary' : 'default'}
            label={ar ? 'طباعة لمورد' : 'Print for a supplier'}
            onClick={() => setPrintOpen(true)}
          />
          <HeaderAction icon={Pencil} label={ar ? 'تعديل الطلب' : 'Revise'} onClick={onRevise} />
          <HeaderAction
            icon={FilePlus2}
            tone={r.sentTo.length > 0 ? 'primary' : 'default'}
            label={ar ? 'إصدار أمر شراء' : 'Issue purchase order'}
            onClick={onAward}
          />
          <HeaderAction
            icon={Trash2}
            tone="danger"
            label={ar ? 'حذف' : 'Delete'}
            onClick={async () => {
              const ok = await confirm({
                title: ar ? `حذف الطلب ${r.requestNo}؟` : `Delete ${r.requestNo}?`,
                confirmLabel: ar ? 'حذف' : 'Delete',
                danger: true,
              });
              if (ok) onDelete();
            }}
          />
        </>
      )}
      {order && (
        <HeaderAction icon={Printer} label={ar ? 'طباعة أمر الشراء' : 'Print order'} onClick={onPrintOrder} />
      )}
      {isOpenOrder && receipts.length > 0 && (
        <HeaderAction icon={XCircle} label={ar ? 'إغلاق الأمر' : 'Close order'} onClick={askClose} />
      )}
      {order && receipts.length === 0 && (
        <HeaderAction
          icon={XCircle}
          tone="danger"
          label={ar ? 'إلغاء الأمر' : 'Cancel order'}
          onClick={async () => {
            const ok = await confirm({
              title: ar ? `إلغاء أمر الشراء ${order.orderNo}؟` : `Cancel ${order.orderNo}?`,
              message: ar ? `يعود الطلب ${r.requestNo} للتفاوض.` : `Request ${r.requestNo} goes back to negotiation.`,
              confirmLabel: ar ? 'إلغاء الأمر' : 'Cancel order',
              danger: true,
            });
            if (ok) onCancelOrder();
          }}
        />
      )}
    </>
  );

  const primary =
    isOpenOrder ? (
      <HeaderAction icon={PackageCheck} tone="primary" label={ar ? 'تسجيل استلام' : 'Record receipt'} onClick={() => onReceive()} />
    ) : undefined;

  const suppliersSent = [...new Set(r.sentTo.map((x) => x.supplierName))];

  return (
    <div className="space-y-5">
      <DetailsViewHeader
        lang={lang}
        title={order ? `${ar ? 'أمر شراء' : 'Purchase order'} ${order.orderNo}` : `${ar ? 'طلب عرض سعر' : 'Request'} ${r.requestNo}`}
        subtitle={
          order
            ? `${order.supplierName} · ${order.date} · ${ar ? 'الطلب' : 'Request'} ${r.requestNo}`
            : `${r.date}${r.revision ? (ar ? ` · التعديل ${r.revision}` : ` · revision ${r.revision}`) : ''}`
        }
        onBack={onBack}
        actions={actions}
        primary={primary}
      />

      <LedgerStatStrip
        items={
          order
            ? [
                { label: ar ? 'قيمة الأمر' : 'Order value incl. VAT', value: formatCurrency(position.valueInclVat, currency) },
                {
                  label: ar ? 'نسبة الاستلام' : 'Received',
                  value: `${position.receivedPct.toFixed(0)}%`,
                  subValue: formatCurrency(position.acceptedValueInclVat, currency),
                  tone: position.stage === 'received' ? 'emerald' : 'default',
                },
                {
                  label: ar ? 'مواد متبقية' : 'Lines outstanding',
                  value: String(position.lines.filter((l) => l.remainingQty > 0.0005).length),
                },
                {
                  label: ar ? 'تالف بانتظار الاستبدال' : 'Awaiting replacement',
                  value: String(position.lines.filter((l) => l.awaitingReplacementQty > 0.0005).length),
                  tone: position.awaitingReplacementQty > 0.0005 ? 'red' : 'default',
                },
              ]
            : [
                { label: ar ? 'المواد' : 'Materials', value: String(r.lines.length) },
                {
                  label: ar ? 'القيمة' : 'Value incl. VAT',
                  value: position.hasPrices ? formatCurrency(position.valueInclVat, currency) : '—',
                  subValue: r.withPrices ? undefined : ar ? 'بدون أسعار' : 'Without prices',
                },
                { label: ar ? 'أُرسل إلى' : 'Sent to', value: ar ? `${suppliersSent.length} مورد` : `${suppliersSent.length}` },
                { label: ar ? 'آخر تعديل' : 'Last revision', value: r.date, subValue: r.revision ? (ar ? `التعديل ${r.revision}` : `rev. ${r.revision}`) : undefined },
              ]
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className={`${TH} text-start`}>{ar ? 'المادة' : 'Material'}</th>
                <th className={`${TH} text-end`}>{order ? (ar ? 'المطلوب' : 'Ordered') : ar ? 'الكمية' : 'Qty'}</th>
                <th className={`${TH} text-end`}>{ar ? 'سعر الوحدة' : 'Unit price incl. VAT'}</th>
                {order ? (
                  <>
                    <th className={`${TH} text-end`}>{ar ? 'الكمية المقبولة' : 'Accepted'}</th>
                    <th className={`${TH} text-end`}>{ar ? 'الكمية المرفوضة' : 'Rejected'}</th>
                    <th className={`${TH} text-end`}>{ar ? 'المتبقي' : 'Remaining'}</th>
                    <th className={`${TH} text-end no-print`} />
                  </>
                ) : (
                  <th className={`${TH} text-end`}>{ar ? 'القيمة' : 'Value incl. VAT'}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {position.lines.map((l) => (
                <tr key={l.line.id}>
                  <td className={`${TD} min-w-[200px]`}>
                    <div className="font-medium text-slate-900 leading-snug">{l.materialName}</div>
                    <div className="text-xs text-slate-500">
                      <span className="font-mono-num">{l.itemCode}</span>
                      {l.line.specs ? ` · ${l.line.specs}` : ''}
                    </div>
                  </td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                    {fmtQty(l.orderedQty)} {l.unit}
                  </td>
                  <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                    {l.line.unitPriceExclVat ? formatUnitPrice(l.line.unitPriceExclVat, vatD) : '—'}
                  </td>
                  {order ? (
                    <>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap text-emerald-700`}>{l.acceptedQty ? fmtQty(l.acceptedQty) : '—'}</td>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap ${l.rejectedQty ? 'text-red-700' : 'text-slate-400'}`}>
                        {l.rejectedQty ? fmtQty(l.rejectedQty) : '—'}
                        {l.awaitingReplacementQty > 0.0005 && (
                          <div className="text-[11px] font-semibold">{ar ? 'بانتظار الاستبدال' : 'Awaiting replacement'}</div>
                        )}
                      </td>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap font-semibold ${l.remainingQty > 0.0005 ? 'text-slate-900' : 'text-slate-400'}`}>
                        {l.remainingQty > 0.0005 ? fmtQty(l.remainingQty) : '—'}
                      </td>
                      <td className={`${TD} text-end whitespace-nowrap no-print`}>
                        {isOpenOrder && l.remainingQty > 0.0005 && (
                          <button
                            type="button"
                            onClick={() => onReceive(l.line.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            {ar ? 'استلام' : 'Receive'}
                          </button>
                        )}
                      </td>
                    </>
                  ) : (
                    <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                      {l.line.unitPriceExclVat ? formatNumber(lineAmounts(l.orderedQty, l.line.unitPriceExclVat, vatD).incl) : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {order && (order.terms || order.closedDate) && (
        <div className="text-xs text-slate-600 space-y-1">
          {order.terms && (
            <div>
              <span className="font-semibold text-slate-700">{ar ? 'الشروط: ' : 'Terms: '}</span>
              {order.terms}
            </div>
          )}
          {order.closedDate && (
            <div>
              <span className="font-semibold text-slate-700">{ar ? 'أُغلق بتاريخ ' : 'Closed on '}</span>
              <span className="font-mono-num">{order.closedDate}</span>
              {order.closeNote ? ` — ${order.closeNote}` : ''}
            </div>
          )}
        </div>
      )}

      {order && (
        <Section title={ar ? 'الاستلامات' : 'Receipts'}>
          {receipts.length === 0 ? (
            <p className="px-5 py-4 text-xs text-slate-500">{ar ? 'لم يُسجل استلام بعد.' : 'No receipts yet.'}</p>
          ) : (
            <table className="w-full text-sm text-start border-collapse">
              <tbody className="divide-y divide-slate-100">
                {receipts.map((d) => {
                  const mat = state.materialRecipes.find((m) => m.id === d.materialId);
                  return (
                    <tr key={d.id}>
                      <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{d.date}</td>
                      <td className={`${TD} font-mono-num text-xs text-slate-500 whitespace-nowrap`}>{d.serialNo ?? ''}</td>
                      <td className={`${TD} text-slate-900`}>{mat?.materialName ?? '—'}</td>
                      <td className={`${TD} text-end font-mono-num whitespace-nowrap`}>
                        {fmtQty(d.deliveredQty)} {mat?.unit}
                        {(d.rejectedQty ?? 0) > 0 && (
                          <div className="text-[11px] text-red-700">
                            {ar ? `مرفوض ${fmtQty(d.rejectedQty!)}` : `${fmtQty(d.rejectedQty!)} rejected`}
                          </div>
                        )}
                      </td>
                      <td className={`${TD} text-xs text-slate-500`}>{d.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Section>
      )}

      {!order && (
        <Section title={ar ? 'النسخ المرسلة للموردين' : 'Copies sent to suppliers'}>
          {r.sentTo.length === 0 ? (
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">{ar ? 'لم يُطبع الطلب لأي مورد بعد.' : 'Not printed for any supplier yet.'}</p>
              <button type="button" onClick={() => setPrintOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950">
                <Printer className="w-3.5 h-3.5" />
                {ar ? 'طباعة لمورد' : 'Print for a supplier'}
              </button>
            </div>
          ) : (
            <table className="w-full text-sm text-start border-collapse">
              <tbody className="divide-y divide-slate-100">
                {[...r.sentTo].reverse().map((x, i) => (
                  <tr key={`${x.supplierName}-${x.revision}-${i}`}>
                    <td className={`${TD} text-slate-900 font-medium`}>{x.supplierName}</td>
                    <td className={`${TD} text-xs text-slate-500 whitespace-nowrap`}>
                      {x.revision ? (ar ? `التعديل ${x.revision}` : `rev. ${x.revision}`) : ar ? 'الأصل' : 'original'}
                    </td>
                    <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{x.date}</td>
                    <td className={`${TD} text-end whitespace-nowrap`}>
                      <button type="button" onClick={() => onPrintRequest(x.supplierName)} className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:text-teal-950">
                        <Printer className="w-3.5 h-3.5" />
                        {ar ? 'طباعة النسخة الحالية' : 'Print current'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}

      {r.history.length > 0 && (
        <Section title={ar ? 'سجل التعديلات' : 'Revisions'}>
          <table className="w-full text-sm text-start border-collapse">
            <tbody className="divide-y divide-slate-100">
              {[{ revision: r.revision, date: r.date, lines: r.lines }, ...r.history].map((h, i, all) => {
                const prev = all[i + 1];
                const changes = prev ? revisionChanges(state, prev.lines, h.lines, lang) : [];
                return (
                  <tr key={h.revision}>
                    <td className={`${TD} text-xs font-semibold text-slate-700 whitespace-nowrap`}>
                      {h.revision ? (ar ? `التعديل ${h.revision}` : `Revision ${h.revision}`) : ar ? 'الأصل' : 'Original'}
                    </td>
                    <td className={`${TD} font-mono-num text-xs text-slate-600 whitespace-nowrap`}>{h.date}</td>
                    <td className={`${TD} text-xs text-slate-600`}>{changes.join('، ') || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      )}

      <PrintRequestDrawer
        open={printOpen}
        lang={lang}
        state={state}
        request={r}
        onClose={() => setPrintOpen(false)}
        onPrint={(name) => {
          setPrintOpen(false);
          onPrintRequest(name);
        }}
        onSavePartner={onSavePartner}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-3 bg-slate-100/60 border-b border-slate-200">
        <h3 className="t-sub">{title}</h3>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}

/** Choose the supplier this copy is addressed to; the same request can go to several suppliers. */
function PrintRequestDrawer({
  open,
  lang,
  state,
  request,
  onClose,
  onPrint,
  onSavePartner,
}: {
  open: boolean;
  lang: Language;
  state: ProjectState;
  request: ProcurementRequest;
  onClose: () => void;
  onPrint: (supplierName: string) => void;
  onSavePartner: (p: PartnerProfile) => void;
}) {
  const ar = lang === 'ar';
  const sentNow = new Set(request.sentTo.filter((x) => x.revision === request.revision).map((x) => x.supplierName));
  const suggested = useMemo(() => {
    for (const l of request.lines) {
      const mat = state.materialRecipes.find((m) => m.id === l.materialId);
      const boq = state.boqItems.find((b) => b.id === l.boqItemId);
      const name = mat?.assignedSupplierName || boq?.primarySupplierName;
      if (name && !sentNow.has(name)) return name;
    }
    return '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.id, request.revision, open]);
  const [supplier, setSupplier] = useState('');
  const value = supplier || suggested;
  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={ar ? 'طباعة الطلب لمورد' : 'Print request for a supplier'}
      subtitle={`${request.requestNo}${request.revision ? (ar ? ` · التعديل ${request.revision}` : ` · rev. ${request.revision}`) : ''}`}
      size="md"
    >
      <div className="p-6 space-y-5">
        <div>
          <label className={LABEL_CLS}>{ar ? 'المورد' : 'Supplier'}</label>
          <PartnerPicker state={state} lang={lang} role="supplier" value={value} onChange={setSupplier} onSavePartner={onSavePartner} required />
          {value && sentNow.has(value) && (
            <p className="mt-1 text-[11px] text-slate-500">{ar ? 'طُبعت له هذه النسخة من قبل.' : 'This revision was already printed for this supplier.'}</p>
          )}
        </div>
        <button
          type="button"
          disabled={!value.trim()}
          onClick={() => {
            onPrint(value.trim());
            setSupplier('');
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
        >
          <Printer className="w-4 h-4" />
          {ar ? 'معاينة وطباعة' : 'Preview and print'}
        </button>
        {sentNow.size > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-1.5">
            <div className="text-xs font-semibold text-slate-600">{ar ? 'طُبعت هذه النسخة لـ' : 'This revision was printed for'}</div>
            {[...sentNow].map((n) => (
              <div key={n} className="flex items-center gap-1.5 text-sm text-slate-800">
                <ClipboardList className="w-3.5 h-3.5 text-slate-400" />
                {n}
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideDrawer>
  );
}
