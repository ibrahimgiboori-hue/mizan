import {
  Language,
  PettyCashCustody,
  ProcurementLine,
  ProcurementRequest,
  ProjectState,
  ReportDocumentData,
  ReportDocumentKpi,
  ReportDocumentTable,
} from '../types';
import { formatCurrency, getExpenseAmounts, inclUnitPrice, lineAmounts, round2, VAT_RATE_DEFAULT } from './calculations';
import { linesValue } from './procurement';
import { localizeCategory } from './categories';
import { defaultSenderName, extractCompanyDetails, projectNameOf } from './documentBuilder';
import { amountToWords } from './numberToWords';
import { findPartnerProfile, formatPartnerSummary } from './partners';

const isArOf = (lang: Language) => lang === 'ar';

function lineRows(state: ProjectState, lines: ProcurementLine[], withPrices: boolean, blankPrices: boolean) {
  const vat = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  return lines.map((l, i) => {
    const mat = state.materialRecipes.find((m) => m.id === l.materialId);
    const price = l.unitPriceExclVat ?? 0;
    return {
      no: i + 1,
      material: mat?.materialName ?? '—',
      specs: l.specs?.trim() || '—',
      unit: mat?.unit ?? '',
      qty: l.qty,
      ...(withPrices
        ? { price: inclUnitPrice(price, vat), total: lineAmounts(l.qty, price, vat).incl }
        : blankPrices
        ? { price: '', total: '' }
        : {}),
    };
  });
}

function lineColumns(lang: Language, priceCols: boolean, priceFormat: 'currency' | 'text') {
  const ar = isArOf(lang);
  return [
    { key: 'no', label: '#', align: 'center' as const },
    { key: 'material', label: ar ? 'المادة' : 'Material', align: 'start' as const },
    { key: 'specs', label: ar ? 'المواصفات' : 'Specifications', align: 'start' as const },
    { key: 'unit', label: ar ? 'الوحدة' : 'Unit', align: 'center' as const },
    { key: 'qty', label: ar ? 'الكمية' : 'Qty', align: 'end' as const, format: 'number' as const },
    ...(priceCols
      ? [
          { key: 'price', label: ar ? 'سعر الوحدة' : 'Unit price incl. VAT', align: 'end' as const, format: priceFormat },
          { key: 'total', label: ar ? 'الإجمالي' : 'Total', align: 'end' as const, format: priceFormat },
        ]
      : []),
  ];
}

function valueKpis(lang: Language, v: { excl: number; vat: number; incl: number }, currency: string): ReportDocumentKpi[] {
  const ar = isArOf(lang);
  return [
    { label: ar ? 'الإجمالي قبل الضريبة' : 'Total before VAT', value: formatCurrency(v.excl, currency), tone: 'default' },
    { label: ar ? 'ضريبة القيمة المضافة' : 'VAT', value: formatCurrency(v.vat, currency), tone: 'default' },
    { label: ar ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT', value: formatCurrency(v.incl, currency), tone: 'teal' },
  ];
}

function baseDoc(state: ProjectState, lang: Language) {
  return {
    createdAt: new Date().toISOString(),
    lang,
    currency: state.projectInfo.currency || 'SAR',
    projectName: projectNameOf(state, lang),
    quotationRef: state.projectInfo.quotationRef,
    senderName: defaultSenderName(state, lang),
    companyDetails: extractCompanyDetails(state, lang),
  };
}

/** Request for quotation addressed to one potential supplier (same number for every supplier and revision). */
export function buildProcurementRequestDocument(
  state: ProjectState,
  lang: Language,
  request: ProcurementRequest,
  supplierName: string
): ReportDocumentData {
  const ar = isArOf(lang);
  const base = baseDoc(state, lang);
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const profile = findPartnerProfile(state, 'supplier', supplierName);
  const withPrices = request.withPrices && request.lines.some((l) => (l.unitPriceExclVat ?? 0) > 0);
  const value = linesValue(request.lines, vatRate);
  const location = state.projectInfo.location?.trim();
  const revisionText =
    request.revision > 0 ? (ar ? ` · التعديل ${request.revision}` : ` · Revision ${request.revision}`) : '';

  const table: ReportDocumentTable = {
    title: withPrices ? (ar ? 'المواد المطلوبة (الأسعار شاملة الضريبة)' : 'Materials requested (prices incl. VAT)') : ar ? 'المواد المطلوبة (الأسعار شاملة الضريبة)' : 'Materials requested (quote prices incl. VAT)',
    columns: lineColumns(lang, true, withPrices ? 'currency' : 'text'),
    rows: lineRows(state, request.lines, withPrices, !withPrices),
    totalsRow: withPrices ? { material: ar ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT', total: value.incl } : undefined,
  };

  const notes = [
    location ? (ar ? `موقع التسليم: ${location}.` : `Delivery to site: ${location}.`) : '',
    ar
      ? 'تُذكر الأسعار شاملة ضريبة القيمة المضافة، وتُبيّن الضريبة في الفاتورة الضريبية.'
      : 'Prices are quoted including VAT; VAT is shown on the tax invoice.',
    request.notes.trim(),
  ]
    .filter(Boolean)
    .join('\n');

  return {
    ...base,
    id: `doc-rfq-${request.id}`,
    refNumber: request.requestNo,
    kind: 'procurement_request',
    category: 'letter',
    sourceTab: 'supply',
    issueDate: request.date,
    title: ar ? 'طلب عرض سعر' : 'Request for Quotation',
    subtitle: `${base.projectName}${revisionText}`,
    recipientName: supplierName,
    recipientMeta: formatPartnerSummary(profile, lang) || undefined,
    letterSalutation: ar ? `السادة / ${supplierName} المحترمين` : `To: ${supplierName}`,
    letterIntro: ar
      ? withPrices
        ? `تحية طيبة وبعد،،، نأمل تأكيد موافقتكم على توريد المواد الموضحة أدناه لمشروع «${base.projectName}» بالكميات والأسعار المبينة، أو موافاتنا بأفضل أسعاركم.`
        : `تحية طيبة وبعد،،، نأمل تزويدنا بعرض سعركم لتوريد المواد الموضحة أدناه لمشروع «${base.projectName}» وفق الكميات والمواصفات المبينة.`
      : withPrices
      ? `Please confirm supply of the materials below for project "${base.projectName}" at the quantities and prices shown, or send your best prices.`
      : `Please send your quotation for supplying the materials below for project "${base.projectName}" per the quantities and specifications shown.`,
    letterClosing: ar
      ? 'نأمل أن يتضمن عرضكم مدة التوريد وشروط الدفع ومدة سريان العرض، مع ذكر رقم الطلب. وتقبلوا فائق التقدير،،،'
      : 'Please include delivery time, payment terms and validity, quoting the request number. Yours faithfully,',
    kpis: withPrices ? valueKpis(lang, value, base.currency) : [],
    tables: [table],
    grandTotalValue: withPrices ? value.incl : undefined,
    grandTotalLabel: withPrices ? (ar ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT') : undefined,
    amountInWords: withPrices ? amountToWords(value.incl, base.currency, lang) : undefined,
    notes,
    signatures: ar
      ? [{ role: 'المشتريات' }, { role: 'الاعتماد' }]
      : [{ role: 'Procurement' }, { role: 'Approval' }],
  };
}

/** Supply order (purchase order) issued to the awarded supplier. */
export function buildSupplyOrderDocument(state: ProjectState, lang: Language, request: ProcurementRequest): ReportDocumentData {
  const ar = isArOf(lang);
  const order = request.order!;
  const base = baseDoc(state, lang);
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const profile = findPartnerProfile(state, 'supplier', order.supplierName);
  const value = linesValue(order.lines, vatRate);
  const incl = value.incl;
  const location = state.projectInfo.location?.trim();
  const gm = state.companyProfile?.generalManager?.trim() || undefined;

  const notes = [
    location ? (ar ? `التسليم بموقع المشروع: ${location}.` : `Delivery to project site: ${location}.`) : '',
    order.terms.trim(),
    ar
      ? 'تُفحص المواد عند الاستلام، وتُرفض الكميات التالفة أو المخالفة للمواصفات ويلتزم المورد باستبدالها دون مقابل.'
      : 'Materials are inspected on receipt; damaged or non-conforming quantities are rejected and replaced by the supplier at no cost.',
    ar
      ? 'يُذكر رقم أمر التوريد في سند التسليم والفاتورة الضريبية.'
      : 'Quote the order number on the delivery note and tax invoice.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    ...base,
    id: `doc-po-${request.id}`,
    refNumber: order.orderNo,
    kind: 'supply_order',
    category: 'letter',
    financialDirection: 'payable',
    sourceTab: 'supply',
    issueDate: order.date,
    title: ar ? 'أمر توريد' : 'Supply Order',
    subtitle: ar
      ? `${base.projectName} · بناءً على طلب عرض السعر ${request.requestNo}`
      : `${base.projectName} · Ref. request ${request.requestNo}`,
    recipientName: order.supplierName,
    recipientMeta: formatPartnerSummary(profile, lang) || undefined,
    letterSalutation: ar ? `السادة / ${order.supplierName} المحترمين` : `To: ${order.supplierName}`,
    letterIntro: ar
      ? `تحية طيبة وبعد،،، بناءً على عرضكم وما تم الاتفاق عليه، نأمل توريد المواد الموضحة أدناه لمشروع «${base.projectName}» بالكميات والأسعار المبينة.`
      : `Further to your offer and our agreement, please supply the materials below for project "${base.projectName}" at the quantities and prices shown.`,
    letterClosing: ar ? 'وتقبلوا فائق التقدير،،،' : 'Yours faithfully,',
    kpis: valueKpis(lang, value, base.currency),
    tables: [
      {
        title: ar ? 'المواد المطلوب توريدها (الأسعار شاملة الضريبة)' : 'Materials to supply (prices incl. VAT)',
        columns: lineColumns(lang, true, 'currency'),
        rows: lineRows(state, order.lines, true, false),
        totalsRow: { material: ar ? 'الإجمالي شامل الضريبة' : 'Total incl. VAT', total: incl },
      },
    ],
    grandTotalValue: incl,
    grandTotalLabel: ar ? 'قيمة أمر التوريد شامل الضريبة' : 'Order value incl. VAT',
    amountInWords: amountToWords(incl, base.currency, lang),
    notes,
    signatures: ar
      ? [
          { role: 'المشتريات' },
          { role: gm ? 'المدير العام — الاعتماد' : 'الاعتماد', name: gm },
          { role: 'المورد — الإقرار بالاستلام والقبول' },
        ]
      : [
          { role: 'Procurement' },
          { role: gm ? 'General Manager — Approval' : 'Approval', name: gm },
          { role: 'Supplier — Acknowledgement' },
        ],
  };
}

/** Settlement (or carry-forward) statement of one custody, printable the moment it is settled. */
export function buildCustodySettlementDocument(
  state: ProjectState,
  lang: Language,
  custody: PettyCashCustody
): ReportDocumentData {
  const ar = isArOf(lang);
  const base = baseDoc(state, lang);
  const vatRate = state.projectInfo.vatRate ?? VAT_RATE_DEFAULT;
  const expenses = state.pettyCashExpenses
    .filter((e) => e.custodyId === custody.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const amounts = expenses.map((e) => getExpenseAmounts(e, vatRate));
  const totExcl = round2(amounts.reduce((s, a) => s + a.excl, 0));
  const totVat = round2(amounts.reduce((s, a) => s + a.vat, 0));
  const spent = round2(amounts.reduce((s, a) => s + a.incl, 0));
  const carried = custody.status === 'Carried Forward';
  const returned = round2(custody.returnedAmountInclVat ?? 0);
  const reimbursed = round2(custody.reimbursedAmountInclVat ?? 0);
  const carriedAmt = round2(custody.carriedForwardAmountInclVat ?? 0);

  const outcome = carried
    ? { label: ar ? 'الرصيد المرحّل على ذمة المشرف' : 'Balance carried forward', value: carriedAmt }
    : reimbursed > 0.005
    ? { label: ar ? 'المدفوع للمشرف (زيادة المصروف)' : 'Reimbursed to supervisor', value: reimbursed }
    : { label: ar ? 'المُعاد للخزينة' : 'Returned to treasury', value: returned };

  return {
    ...base,
    id: `doc-cst-${custody.id}`,
    refNumber: custody.custodyRef,
    kind: 'custody_settlement',
    category: 'report',
    financialDirection: 'internal',
    sourceTab: 'pettyCash',
    issueDate: custody.settlementDate || custody.date,
    title: carried ? (ar ? 'محضر ترحيل رصيد عهدة' : 'Custody Carry-Forward Statement') : ar ? 'محضر تصفية عهدة' : 'Custody Settlement Statement',
    subtitle: ar
      ? `${base.projectName} · المشرف: ${custody.supervisorName} · تاريخ الصرف ${custody.date}`
      : `${base.projectName} · Supervisor: ${custody.supervisorName} · Issued ${custody.date}`,
    recipientName: custody.supervisorName,
    kpis: [
      { label: ar ? 'قيمة العهدة' : 'Custody amount', value: formatCurrency(custody.issuedAmountInclVat, base.currency), tone: 'default' },
      {
        label: ar ? 'المصروف المعتمد' : 'Approved spend',
        value: formatCurrency(spent, base.currency),
        subValue: ar ? `${expenses.length} مصروف` : `${expenses.length} expense(s)`,
        tone: 'teal',
      },
      { label: outcome.label, value: formatCurrency(outcome.value, base.currency), tone: carried ? 'amber' : 'emerald' },
    ],
    tables: [
      {
        title: ar ? 'بيان المصروفات' : 'Expenses',
        columns: [
          { key: 'date', label: ar ? 'التاريخ' : 'Date', align: 'start' },
          { key: 'desc', label: ar ? 'البيان' : 'Description', align: 'start' },
          { key: 'cat', label: ar ? 'الفئة' : 'Category', align: 'start' },
          { key: 'receipt', label: ar ? 'رقم الإيصال' : 'Receipt', align: 'start' },
          { key: 'excl', label: ar ? 'بدون الضريبة' : 'Excl. VAT', align: 'end', format: 'currency' },
          { key: 'vat', label: ar ? 'الضريبة' : 'VAT', align: 'end', format: 'currency' },
          { key: 'incl', label: ar ? 'الإجمالي' : 'Total', align: 'end', format: 'currency' },
        ],
        rows: expenses.map((e, i) => ({
          date: e.date,
          desc: e.description,
          cat: localizeCategory(e.category, lang),
          receipt: e.receiptRef || '—',
          excl: amounts[i].excl,
          vat: amounts[i].vat,
          incl: amounts[i].incl,
        })),
        totalsRow: { date: ar ? 'الإجمالي' : 'Total', excl: totExcl, vat: totVat, incl: spent },
      },
    ],
    grandTotalValue: outcome.value,
    grandTotalLabel: outcome.label,
    amountInWords: outcome.value > 0.005 ? amountToWords(outcome.value, base.currency, lang) : undefined,
    notes: custody.notes?.trim() || undefined,
    signatures: ar
      ? [{ role: 'المشرف — مستلم العهدة', name: custody.supervisorName }, { role: 'المحاسب' }, { role: 'الاعتماد' }]
      : [{ role: 'Supervisor — custody holder', name: custody.supervisorName }, { role: 'Accountant' }, { role: 'Approval' }],
  };
}
