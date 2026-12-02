import React from 'react';
import { ReportDocumentData, ReportTableColumn } from '../../types';
import { formatCurrency, formatNumber } from '../../utils/calculations';
import { useBrand } from './Brand';

function formatCell(
  val: string | number | undefined,
  col: ReportTableColumn,
  currency: string
): string {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number') {
    if (col.format === 'currency') return formatCurrency(val, currency);
    if (col.format === 'percent') return `${formatNumber(val, 1)}%`;
    if (col.format === 'number') return formatNumber(val, 2);
  }
  return String(val);
}

function formatIban(raw?: string): string {
  if (!raw) return '—';
  const clean = raw.toUpperCase().replace(/\s+/g, '').trim();
  if (!clean) return '—';
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * Clean, ink-saving A4 document sheet designed for:
 * 1) High-clarity preview inside the Document Studio
 * 2) Direct laser printing / Save-as-PDF on plain paper OR pre-printed company letterhead
 * Zero colored backgrounds, zero heavy ink fills — pure typographic structure & crisp rules.
 */
export function LuxuryDocumentSheet({ doc }: { doc: ReportDocumentData }) {
  const { logoUrl } = useBrand();
  const isAr = doc.lang === 'ar';
  const isLetterhead = Boolean(doc.letterheadMode);

  const bank = doc.paymentBankDetails;
  const hasBankDetails = Boolean(
    bank && (bank.bankName || bank.beneficiaryName || bank.accountNumber || bank.iban)
  );

  const isUnifiedNational = /^7\d{9}$/.test((doc.companyDetails?.crNumber ?? '').trim());
  const crLabel = isUnifiedNational
    ? isAr
      ? 'الرقم الموحد:'
      : 'Unified No.:'
    : isAr
    ? 'س.ت:'
    : 'CR:';

  const companyMetaParts = [
    doc.companyDetails?.crNumber ? `${crLabel} ${doc.companyDetails.crNumber}` : '',
    doc.companyDetails?.vatNumber
      ? `${isAr ? 'الرقم الضريبي:' : 'VAT:'} ${doc.companyDetails.vatNumber}`
      : '',
    doc.companyDetails?.nationalAddress || '',
  ].filter(Boolean);

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="bg-[#ffffff] text-[#111111] border border-[#bdbdbd] rounded-xl overflow-hidden print:border-0 print:rounded-none"
    >
      <div
        className={`px-7 pb-7 space-y-5 ${
          isLetterhead ? 'pt-16 print:pt-[32mm]' : 'pt-7 print:pt-4'
        }`}
      >
        {/* 1. Clean Monochrome Header (Zero Ink Fill — Letterhead Friendly) */}
        <div className="pb-4 border-b-2 border-[#111111] flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            {!isLetterhead && (
              <>
                <img src={logoUrl} alt="" className="h-16 w-auto object-contain mb-2" />
                <div className="text-xs font-bold text-[#111111] tracking-wide">
                  {doc.senderName}
                </div>
                {companyMetaParts.length > 0 && (
                  <div className="text-[11px] text-[#4a4a4a] flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-num">
                    {companyMetaParts.map((part, idx) => (
                      <React.Fragment key={idx}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <span>{part}</span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </>
            )}
            <h1 className="text-lg sm:text-xl font-bold text-[#111111] leading-snug pt-0.5">
              {doc.title}
            </h1>
            {doc.subtitle && <div className="text-xs text-[#4a4a4a]">{doc.subtitle}</div>}
          </div>

          <div className="border border-[#333333] rounded-md px-3.5 py-2 text-xs shrink-0 space-y-1 bg-[#ffffff]">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#4a4a4a] font-semibold">{isAr ? 'المرجع' : 'Ref'}</span>
              <span className="font-mono-num font-bold text-[#111111]">{doc.refNumber}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-[#d4d4d4] pt-1">
              <span className="text-[#4a4a4a] font-semibold">{isAr ? 'التاريخ' : 'Date'}</span>
              <span className="font-mono-num font-semibold text-[#111111]">{doc.issueDate}</span>
            </div>
          </div>
        </div>

        {/* 2. Project & Recipient Metadata Grid (Pure White, Crisp Rules) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 border border-[#999999] rounded-md overflow-hidden text-xs bg-[#ffffff]">
          <div className="grid grid-cols-3 border-b sm:border-b-0 sm:border-e border-[#999999]">
            <div className="px-3 py-2 font-semibold text-[#4a4a4a] border-e border-[#d4d4d4]">
              {isAr ? 'المشروع' : 'Project'}
            </div>
            <div className="col-span-2 px-3 py-2 font-bold text-[#111111]">{doc.projectName}</div>
            <div className="px-3 py-2 font-semibold text-[#4a4a4a] border-t border-e border-[#d4d4d4]">
              {isAr ? 'رقم العقد' : 'Contract Ref'}
            </div>
            <div className="col-span-2 px-3 py-2 font-mono-num font-semibold text-[#111111] border-t border-[#d4d4d4]">
              {doc.quotationRef}
            </div>
          </div>

          <div className="grid grid-cols-3">
            <div className="px-3 py-2 font-semibold text-[#4a4a4a] border-e border-[#d4d4d4]">
              {isAr ? 'الموجّه إليه' : 'Addressed To'}
            </div>
            <div className="col-span-2 px-3 py-2 font-bold text-[#111111]">
              {doc.recipientName || (isAr ? 'الإدارة العليا' : 'Executive Management')}
            </div>
            <div className="px-3 py-2 font-semibold text-[#4a4a4a] border-t border-e border-[#d4d4d4]">
              {doc.phaseLabel ? (isAr ? 'نطاق المستخلص' : 'Claim Scope') : isAr ? 'التفاصيل' : 'Details'}
            </div>
            <div className="col-span-2 px-3 py-2 text-[#222222] border-t border-[#d4d4d4]">
              {doc.phaseLabel || doc.recipientMeta || (isAr ? 'تقرير معتمد' : 'Certified Report')}
            </div>
          </div>
        </div>

        {/* 3. Formal Letter Salutation & Prose (for Official Letters) */}
        {doc.category === 'letter' && (doc.letterSalutation || doc.letterIntro) && (
          <div className="space-y-2 px-0.5">
            {doc.letterSalutation && (
              <div className="text-sm font-bold text-[#111111]">{doc.letterSalutation}</div>
            )}
            {doc.letterIntro && (
              <p className="text-xs sm:text-[13px] text-[#222222] leading-relaxed">
                {doc.letterIntro}
              </p>
            )}
          </div>
        )}

        {/* 4. Executive KPI Summary Grid (2 cards per row, pure white, crisp borders) */}
        {doc.kpis.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 avoid-break">
            {doc.kpis.slice(0, 4).map((kpi, idx) => {
              const isOddLast = doc.kpis.slice(0, 4).length === 3 && idx === 2;
              return (
                <div
                  key={idx}
                  className={`rounded-md border border-[#999999] bg-[#ffffff] px-4 py-3 flex flex-col justify-between ${
                    isOddLast ? 'sm:col-span-2 print:col-span-2' : ''
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#4a4a4a] leading-snug">
                      {kpi.label}
                    </div>
                    <div className="mt-1.5 text-lg sm:text-xl font-bold font-mono-num tracking-tight leading-none text-[#111111]">
                      {kpi.value}
                    </div>
                  </div>
                  {kpi.lines && kpi.lines.length > 0 ? (
                    <div className="mt-2.5 pt-2 border-t border-[#d4d4d4] space-y-1">
                      {kpi.lines.slice(0, 2).map((line, lIdx) => (
                        <div
                          key={lIdx}
                          className="flex items-center justify-between gap-2 text-[11px] leading-tight"
                        >
                          <span className="text-[#4a4a4a] whitespace-nowrap">{line.label}</span>
                          <span className="font-mono-num font-semibold text-[#111111] whitespace-nowrap">
                            {line.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : kpi.subValue ? (
                    <div className="mt-2 pt-1.5 border-t border-[#d4d4d4] text-[11px] text-[#4a4a4a] font-mono-num truncate">
                      {kpi.subValue}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {/* 5. Structured Financial Tables (Pure White, Crisp Accounting Rules) */}
        <div className="space-y-5">
          {doc.tables.map((table, tIdx) => (
            <div key={tIdx} className="space-y-2">
              {table.title && (
                <h3 className="text-xs sm:text-sm font-bold text-[#111111] pb-1 border-b border-[#111111]">
                  {table.title}
                </h3>
              )}
              <div className="overflow-x-auto border border-[#999999] rounded-md">
                <table className="w-full text-xs border-collapse bg-[#ffffff]">
                  <thead>
                    <tr className="bg-[#ffffff] text-[#111111] border-b-2 border-[#111111]">
                      {table.columns.map((col, cIdx) => (
                        <th
                          key={col.key}
                          className={`py-2.5 px-3 font-bold whitespace-nowrap ${
                            cIdx > 0 ? 'border-s border-[#d4d4d4]' : ''
                          } ${
                            col.align === 'center'
                              ? 'text-center'
                              : col.align === 'end'
                              ? 'text-end'
                              : 'text-start'
                          }`}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#d4d4d4]">
                    {table.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={table.columns.length}
                          className="py-6 text-center text-[#555555] italic"
                        >
                          {isAr ? 'لا توجد بيانات مطابقة' : 'No matching records'}
                        </td>
                      </tr>
                    ) : (
                      table.rows.map((r, rIdx) => (
                        <tr key={rIdx} className="bg-[#ffffff]">
                          {table.columns.map((col, cIdx) => (
                            <td
                              key={col.key}
                              className={`py-2 px-3 text-[#111111] ${
                                cIdx > 0 ? 'border-s border-[#e5e5e5]' : ''
                              } ${
                                col.format === 'currency' ||
                                col.format === 'number' ||
                                col.format === 'percent'
                                  ? 'font-mono-num'
                                  : ''
                              } ${
                                col.align === 'center'
                                  ? 'text-center'
                                  : col.align === 'end'
                                  ? 'text-end'
                                  : 'text-start'
                              }`}
                            >
                              {formatCell(r[col.key], col, doc.currency)}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {table.totalsRow && (
                    <tfoot>
                      <tr className="bg-[#ffffff] text-[#111111] font-bold border-t-2 border-[#111111]">
                        {table.columns.map((col, cIdx) => (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 border-b-[3px] border-double border-[#111111] ${
                              cIdx > 0 ? 'border-s border-[#d4d4d4]' : ''
                            } ${
                              col.format === 'currency' ||
                              col.format === 'number' ||
                              col.format === 'percent'
                                ? 'font-mono-num'
                                : ''
                            } ${
                              col.align === 'center'
                                ? 'text-center'
                                : col.align === 'end'
                                ? 'text-end'
                                : 'text-start'
                            }`}
                          >
                            {formatCell(table.totalsRow?.[col.key], col, doc.currency)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ))}
        </div>

        {/* 6. Amount in Words (Tafqeet — Crisp Monochrome Frame) */}
        {doc.amountInWords && (
          <div className="avoid-break bg-[#ffffff] border border-[#333333] rounded-md px-4 py-2.5 text-xs flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#4a4a4a]">
              {isAr ? 'المبلغ كتابةً:' : 'Amount in Words:'}
            </span>
            <span className="font-bold text-[#111111]">{doc.amountInWords}</span>
          </div>
        )}

        {/* 6B. Official Bank Transfer & Payment Details (Claim Reports Only — Pure White & Crisp) */}
        {hasBankDetails && bank && (
          <div className="avoid-break border-[1.5px] border-[#111111] bg-[#ffffff] rounded-md overflow-hidden text-xs">
            <div className="px-4 py-2 border-b border-[#111111] flex flex-wrap items-center justify-between gap-2 bg-[#ffffff]">
              <span className="font-bold text-[#111111]">
                {isAr ? 'بيانات الدفع والتحويل البنكي' : 'Bank Transfer & Payment Details'}
              </span>
              {(doc.companyDetails?.crNumber || doc.companyDetails?.vatNumber) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#333333] font-mono-num">
                  {doc.companyDetails.crNumber && (
                    <span>
                      {crLabel} {doc.companyDetails.crNumber}
                    </span>
                  )}
                  {doc.companyDetails.vatNumber && (
                    <span>
                      {isAr ? 'الرقم الضريبي:' : 'VAT:'} {doc.companyDetails.vatNumber}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 divide-y sm:divide-y-0 border-b border-[#d4d4d4]">
              <div className="px-4 py-2.5 sm:border-e print:border-e border-[#d4d4d4]">
                <div className="text-[10px] font-semibold text-[#4a4a4a]">
                  {isAr ? 'اسم المستفيد' : 'Beneficiary Name'}
                </div>
                <div className="font-bold text-[#111111] mt-0.5">
                  {bank.beneficiaryName || doc.senderName}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-semibold text-[#4a4a4a]">
                  {isAr ? 'اسم البنك' : 'Bank Name'}
                </div>
                <div className="font-bold text-[#111111] mt-0.5">{bank.bankName || '—'}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 divide-y sm:divide-y-0">
              <div className="px-4 py-2.5 sm:border-e print:border-e border-[#d4d4d4]">
                <div className="text-[10px] font-semibold text-[#4a4a4a]">
                  {isAr ? 'رقم الآيبان (IBAN)' : 'IBAN Number'}
                </div>
                <div
                  dir="ltr"
                  className={`font-mono-num font-bold text-[#111111] mt-0.5 whitespace-nowrap ${
                    isAr ? 'text-right' : 'text-left'
                  }`}
                >
                  {formatIban(bank.iban)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-semibold text-[#4a4a4a]">
                  {bank.accountNumber
                    ? isAr
                      ? 'رقم الحساب البنكي'
                      : 'Account Number'
                    : isAr
                    ? 'مرجع التحويل'
                    : 'Transfer Reference'}
                </div>
                <div
                  dir="ltr"
                  className={`font-mono-num font-bold text-[#111111] mt-0.5 ${
                    isAr ? 'text-right' : 'text-left'
                  }`}
                >
                  {bank.accountNumber || bank.transferRef || doc.refNumber}
                </div>
              </div>
            </div>

            {((bank.accountNumber && (bank.transferRef || doc.refNumber)) || bank.paymentTerms) && (
              <div className="px-4 py-2 border-t border-[#d4d4d4] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#333333]">
                {bank.accountNumber && (bank.transferRef || doc.refNumber) && (
                  <span>
                    <strong className="text-[#111111]">
                      {isAr ? 'مرجع التحويل: ' : 'Transfer Ref: '}
                    </strong>
                    <span className="font-mono-num">{bank.transferRef || doc.refNumber}</span>
                  </span>
                )}
                {bank.paymentTerms && (
                  <span>
                    <strong className="text-[#111111]">
                      {isAr ? 'شروط السداد: ' : 'Payment Terms: '}
                    </strong>
                    {bank.paymentTerms}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Optional Notes & Closing */}
        {doc.notes && (
          <div className="text-xs text-[#222222] bg-[#ffffff] border border-[#bdbdbd] rounded-md px-4 py-2.5">
            <strong className="text-[#111111]">{isAr ? 'ملاحظات: ' : 'Notes: '}</strong>
            {doc.notes}
          </div>
        )}

        {doc.letterClosing && (
          <div className="text-xs sm:text-sm font-semibold text-[#111111] pt-1">
            {doc.letterClosing}
          </div>
        )}

        {/* 7. Formal 3-Column Executive Signatures */}
        {doc.signatures.length > 0 && (
          <div className="avoid-break pt-5 mt-4 border-t border-[#999999] grid grid-cols-3 gap-6 text-center">
            {doc.signatures.map((sig, i) => (
              <div key={i} className="space-y-6">
                <div>
                  <div className="text-[11px] font-bold text-[#4a4a4a]">{sig.role}</div>
                  {sig.name && (
                    <div className="text-xs font-bold text-[#111111] mt-1">{sig.name}</div>
                  )}
                </div>
                <div className="border-b border-dashed border-[#666666] mx-3" />
              </div>
            ))}
          </div>
        )}

        {/* Quiet Document Footer (Omitted in Letterhead Mode to avoid clashing with stationery footer) */}
        {!isLetterhead && (
          <div className="pt-3 border-t border-[#d4d4d4] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#555555]">
            <span>
              {doc.senderName}
              {doc.companyDetails?.crNumber
                ? ` · ${crLabel} ${doc.companyDetails.crNumber}`
                : ''}
              {doc.companyDetails?.vatNumber
                ? ` · ${isAr ? 'ض.ق.م' : 'VAT'} ${doc.companyDetails.vatNumber}`
                : ''}
            </span>
            <span className="font-mono-num">
              {doc.refNumber} · {doc.issueDate}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
