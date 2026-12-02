import { ReportDocumentData, ReportTableColumn } from '../types';
import { formatCurrency, formatNumber } from './calculations';
import { downloadBlob } from './storage';
import { getLetterheadMode, pageMarginsMm } from './printLayout';

/**
 * Pure monochrome ink-saving palette for laser printing & pre-printed company letterhead.
 * Zero colored backgrounds, zero tinted fills — pure crisp typography and clean rules.
 */
const INK = {
  black: '111111',
  dark: '222222',
  muted: '4A4A4A',
  borderStrong: '111111',
  borderMed: '888888',
  borderLight: 'CCCCCC',
  white: 'FFFFFF',
};

function safeFilename(doc: ReportDocumentData, ext: string): string {
  const clean = `${doc.refNumber}_${doc.title}`
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 85);
  return `${clean}.${ext}`;
}

function formatCellDisplay(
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

function crLabelOf(crNumber: string | undefined, isAr: boolean): string {
  const isUnified = /^7\d{9}$/.test((crNumber ?? '').trim());
  if (isUnified) return isAr ? 'الرقم الموحد:' : 'Unified No.:';
  return isAr ? 'س.ت:' : 'CR:';
}

function resolveLetterheadMode(doc: ReportDocumentData): boolean {
  return doc.letterheadMode ?? getLetterheadMode();
}

// =============================================================================
// 1. INK-SAVING EXCEL EXPORTER (ExcelJS — Pure White, Crisp Accounting Borders)
// =============================================================================

export async function exportDocumentToLuxuryExcel(doc: ReportDocumentData): Promise<void> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = doc.senderName;
  wb.created = new Date();
  const isAr = doc.lang === 'ar';
  const isLetterhead = resolveLetterheadMode(doc);
  const fontName = 'Calibri';

  const tables = doc.tables.length > 0 ? doc.tables : [];

  tables.forEach((table, idx) => {
    const rawName = (table.title || doc.title)
      .replace(/[\\/?*[\]:]/g, ' ')
      .trim()
      .slice(0, 28);
    const sheetName = rawName || (isAr ? `تقرير_${idx + 1}` : `Sheet_${idx + 1}`);
    const ws = wb.addWorksheet(sheetName, {
      views: [{ rightToLeft: isAr, showGridLines: true }],
      pageSetup: {
        paperSize: 9, // A4
        orientation: table.columns.length > 6 ? 'landscape' : 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.4,
          right: 0.4,
          top: isLetterhead ? pageMarginsMm(true).top / 25.4 : 0.5,
          bottom: isLetterhead ? pageMarginsMm(true).bottom / 25.4 : 0.5,
          header: 0.25,
          footer: 0.25,
        },
      },
    });

    const colCount = Math.max(4, table.columns.length);
    let cursorRow = 1;

    // Row 1 (Plain paper only): Clean sender & reference header (no dark fill)
    if (!isLetterhead) {
      ws.mergeCells(cursorRow, 1, cursorRow, colCount);
      const r1 = ws.getRow(cursorRow);
      r1.height = 24;
      const c1 = ws.getCell(cursorRow, 1);
      const idParts = [
        doc.senderName,
        doc.companyDetails?.crNumber
          ? `${crLabelOf(doc.companyDetails.crNumber, isAr)} ${doc.companyDetails.crNumber}`
          : '',
        doc.companyDetails?.vatNumber
          ? `${isAr ? 'الرقم الضريبي:' : 'VAT:'} ${doc.companyDetails.vatNumber}`
          : '',
        `${isAr ? 'المرجع:' : 'Ref:'} ${doc.refNumber}`,
      ].filter(Boolean);
      c1.value = idParts.join('   |   ');
      c1.font = { name: fontName, size: 10.5, bold: true, color: { argb: `FF${INK.muted}` } };
      c1.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle' };
      cursorRow += 1;
    }

    // Document Title Row (Pure white, bold black, strong bottom rule)
    ws.mergeCells(cursorRow, 1, cursorRow, colCount);
    const rTitle = ws.getRow(cursorRow);
    rTitle.height = 30;
    const cTitle = ws.getCell(cursorRow, 1);
    cTitle.value = isLetterhead ? `${doc.title}   (${doc.refNumber})` : doc.title;
    cTitle.font = { name: fontName, size: 14, bold: true, color: { argb: `FF${INK.black}` } };
    cTitle.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle' };
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(cursorRow, c).border = {
        bottom: { style: 'medium', color: { argb: `FF${INK.borderStrong}` } },
      };
    }
    cursorRow += 1;

    // Metadata Strip (Pure white, crisp thin bottom border)
    ws.mergeCells(cursorRow, 1, cursorRow, colCount);
    const rMeta = ws.getRow(cursorRow);
    rMeta.height = 22;
    const metaParts = [
      `${isAr ? 'المشروع:' : 'Project:'} ${doc.projectName}`,
      `${isAr ? 'العقد:' : 'Ref:'} ${doc.quotationRef}`,
      `${isAr ? 'التاريخ:' : 'Date:'} ${doc.issueDate}`,
      doc.recipientName ? `${isAr ? 'الموجّه إليه:' : 'To:'} ${doc.recipientName}` : '',
    ].filter(Boolean);
    const cMeta = ws.getCell(cursorRow, 1);
    cMeta.value = metaParts.join('   ·   ');
    cMeta.font = { name: fontName, size: 10, bold: true, color: { argb: `FF${INK.dark}` } };
    cMeta.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle' };
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(cursorRow, c).border = {
        bottom: { style: 'thin', color: { argb: `FF${INK.borderMed}` } },
      };
    }
    cursorRow += 2;

    // On first sheet, add KPI Grid (2 cards per row, pure white, crisp thin borders)
    if (idx === 0 && doc.kpis.length > 0) {
      const kpiSlice = doc.kpis.slice(0, 4);
      const halfSpan = Math.max(1, Math.floor(colCount / 2));

      for (let pairStart = 0; pairStart < kpiSlice.length; pairStart += 2) {
        const pair = kpiSlice.slice(pairStart, pairStart + 2);
        const hasDetails = pair.some((k) => (k.lines && k.lines.length > 0) || Boolean(k.subValue));
        ws.getRow(cursorRow).height = 18;
        ws.getRow(cursorRow + 1).height = 26;
        if (hasDetails) ws.getRow(cursorRow + 2).height = 19;

        for (let p = 0; p < pair.length; p++) {
          const kpi = pair[p];
          const startC = pair.length === 1 ? 1 : p === 0 ? 1 : halfSpan + 1;
          const endC = pair.length === 1 ? colCount : p === 0 ? halfSpan : colCount;
          if (endC > startC) {
            ws.mergeCells(cursorRow, startC, cursorRow, endC);
            ws.mergeCells(cursorRow + 1, startC, cursorRow + 1, endC);
            if (hasDetails) ws.mergeCells(cursorRow + 2, startC, cursorRow + 2, endC);
          }

          const lCell = ws.getCell(cursorRow, startC);
          lCell.value = kpi.label;
          lCell.font = { name: fontName, size: 9, bold: true, color: { argb: `FF${INK.muted}` } };
          lCell.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', indent: 1 };

          const vCell = ws.getCell(cursorRow + 1, startC);
          vCell.value = kpi.value;
          vCell.font = { name: fontName, size: 13, bold: true, color: { argb: `FF${INK.black}` } };
          vCell.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', indent: 1 };

          if (hasDetails) {
            const detailText =
              kpi.lines && kpi.lines.length > 0
                ? kpi.lines.map((ln) => `${ln.label}: ${ln.value}`).join('  |  ')
                : kpi.subValue || '';
            const dCell = ws.getCell(cursorRow + 2, startC);
            dCell.value = detailText;
            dCell.font = { name: fontName, size: 8.5, color: { argb: `FF${INK.muted}` } };
            dCell.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', indent: 1 };
          }

          const lastRowOffset = hasDetails ? 2 : 1;
          for (let c = startC; c <= endC; c++) {
            ws.getCell(cursorRow, c).border = {
              top: { style: 'thin', color: { argb: `FF${INK.borderMed}` } },
              left: c === startC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
              right: c === endC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
            };
            ws.getCell(cursorRow + 1, c).border = {
              left: c === startC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
              right: c === endC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
              bottom:
                lastRowOffset === 1
                  ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } }
                  : undefined,
            };
            if (hasDetails) {
              ws.getCell(cursorRow + 2, c).border = {
                top: { style: 'hair', color: { argb: `FF${INK.borderLight}` } },
                bottom: { style: 'thin', color: { argb: `FF${INK.borderMed}` } },
                left: c === startC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
                right: c === endC ? { style: 'thin', color: { argb: `FF${INK.borderMed}` } } : undefined,
              };
            }
          }
        }
        cursorRow += hasDetails ? 3 : 2;
      }
      cursorRow += 1;
    }

    if (idx === 0 && doc.category === 'letter' && (doc.letterSalutation || doc.letterIntro)) {
      ws.mergeCells(cursorRow, 1, cursorRow, colCount);
      ws.getRow(cursorRow).height = 22;
      const sc = ws.getCell(cursorRow, 1);
      sc.value = doc.letterSalutation || '';
      sc.font = { name: fontName, size: 11, bold: true, color: { argb: `FF${INK.black}` } };
      sc.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle' };
      cursorRow += 1;

      if (doc.letterIntro) {
        ws.mergeCells(cursorRow, 1, cursorRow, colCount);
        ws.getRow(cursorRow).height = 40;
        const ic = ws.getCell(cursorRow, 1);
        ic.value = doc.letterIntro;
        ic.font = { name: fontName, size: 10, color: { argb: `FF${INK.dark}` } };
        ic.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', wrapText: true };
        cursorRow += 2;
      }
    }

    // Table Section Title
    if (table.title) {
      ws.mergeCells(cursorRow, 1, cursorRow, colCount);
      ws.getRow(cursorRow).height = 22;
      const tc = ws.getCell(cursorRow, 1);
      tc.value = table.title;
      tc.font = { name: fontName, size: 11, bold: true, color: { argb: `FF${INK.black}` } };
      tc.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle' };
      cursorRow += 1;
    }

    // Table Header Row (Pure white, bold black text, crisp medium bottom border)
    const headerRow = ws.getRow(cursorRow);
    headerRow.height = 26;
    table.columns.forEach((col, cIdx) => {
      const cell = headerRow.getCell(cIdx + 1);
      cell.value = col.label;
      cell.font = { name: fontName, size: 10, bold: true, color: { argb: `FF${INK.black}` } };
      cell.alignment = {
        horizontal:
          col.align === 'center'
            ? 'center'
            : col.align === 'end'
            ? isAr
              ? 'left'
              : 'right'
            : isAr
            ? 'right'
            : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: `FF${INK.borderStrong}` } },
        bottom: { style: 'medium', color: { argb: `FF${INK.borderStrong}` } },
        left: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
        right: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
      };
    });
    cursorRow += 1;

    // Data Rows (Pure white — zero zebra fill)
    if (table.rows.length === 0) {
      ws.mergeCells(cursorRow, 1, cursorRow, colCount);
      ws.getRow(cursorRow).height = 22;
      const ec = ws.getCell(cursorRow, 1);
      ec.value = isAr ? 'لا توجد بيانات مسجلة' : 'No records found';
      ec.font = { name: fontName, size: 10, italic: true, color: { argb: `FF${INK.muted}` } };
      ec.alignment = { horizontal: 'center', vertical: 'middle' };
      cursorRow += 1;
    } else {
      table.rows.forEach((rowData) => {
        const row = ws.getRow(cursorRow);
        row.height = 22;
        table.columns.forEach((col, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          const raw = rowData[col.key];
          cell.value = raw === undefined || raw === null ? '' : raw;
          cell.font = { name: fontName, size: 10, color: { argb: `FF${INK.dark}` } };
          cell.alignment = {
            horizontal:
              col.align === 'center'
                ? 'center'
                : col.align === 'end'
                ? isAr
                  ? 'left'
                  : 'right'
                : isAr
                ? 'right'
                : 'left',
            vertical: 'middle',
            wrapText: true,
          };
          if (typeof raw === 'number') {
            if (col.format === 'currency') cell.numFmt = '#,##0.00';
            else if (col.format === 'percent') cell.numFmt = '0.0"%"';
            else if (col.format === 'number') cell.numFmt = '#,##0.##';
          }
          cell.border = {
            top: { style: 'hair', color: { argb: `FF${INK.borderLight}` } },
            bottom: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
            left: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
            right: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
          };
        });
        cursorRow += 1;
      });
    }

    // Totals Row (Pure white, bold black, accounting double bottom rule)
    if (table.totalsRow) {
      const totRow = ws.getRow(cursorRow);
      totRow.height = 25;
      table.columns.forEach((col, cIdx) => {
        const cell = totRow.getCell(cIdx + 1);
        const raw = table.totalsRow?.[col.key];
        cell.value = raw === undefined || raw === null ? '' : raw;
        cell.font = { name: fontName, size: 10.5, bold: true, color: { argb: `FF${INK.black}` } };
        cell.alignment = {
          horizontal:
            col.align === 'center'
              ? 'center'
              : col.align === 'end'
              ? isAr
                ? 'left'
                : 'right'
              : isAr
              ? 'right'
              : 'left',
          vertical: 'middle',
        };
        if (typeof raw === 'number') {
          if (col.format === 'currency') cell.numFmt = '#,##0.00';
          else if (col.format === 'percent') cell.numFmt = '0.0"%"';
          else if (col.format === 'number') cell.numFmt = '#,##0.##';
        }
        cell.border = {
          top: { style: 'medium', color: { argb: `FF${INK.borderStrong}` } },
          bottom: { style: 'double', color: { argb: `FF${INK.borderStrong}` } },
          left: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
          right: { style: 'thin', color: { argb: `FF${INK.borderLight}` } },
        };
      });
      cursorRow += 2;
    }

    // Amount in Words + Payment Bank Details + Signatures on last table
    if (idx === tables.length - 1) {
      if (doc.amountInWords) {
        ws.mergeCells(cursorRow, 1, cursorRow, colCount);
        ws.getRow(cursorRow).height = 26;
        const wc = ws.getCell(cursorRow, 1);
        wc.value = `${isAr ? 'المبلغ كتابةً:' : 'Amount in Words:'}  ${doc.amountInWords}`;
        wc.font = { name: fontName, size: 10.5, bold: true, color: { argb: `FF${INK.black}` } };
        wc.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', indent: 1 };
        for (let c = 1; c <= colCount; c++) {
          ws.getCell(cursorRow, c).border = {
            top: { style: 'thin', color: { argb: `FF${INK.borderStrong}` } },
            bottom: { style: 'thin', color: { argb: `FF${INK.borderStrong}` } },
            left: c === 1 ? { style: 'thin', color: { argb: `FF${INK.borderStrong}` } } : undefined,
            right: c === colCount ? { style: 'thin', color: { argb: `FF${INK.borderStrong}` } } : undefined,
          };
        }
        cursorRow += 2;
      }

      const bank = doc.paymentBankDetails;
      if (bank && (bank.bankName || bank.beneficiaryName || bank.accountNumber || bank.iban)) {
        ws.mergeCells(cursorRow, 1, cursorRow, colCount);
        ws.getRow(cursorRow).height = 22;
        const bhc = ws.getCell(cursorRow, 1);
        const taxBits = [
          doc.companyDetails?.crNumber
            ? `${crLabelOf(doc.companyDetails.crNumber, isAr)} ${doc.companyDetails.crNumber}`
            : '',
          doc.companyDetails?.vatNumber
            ? `${isAr ? 'الرقم الضريبي:' : 'VAT:'} ${doc.companyDetails.vatNumber}`
            : '',
        ].filter(Boolean);
        bhc.value = [
          isAr ? 'بيانات الدفع والتحويل البنكي' : 'Bank Transfer & Payment Details',
          ...taxBits,
        ].join('   |   ');
        bhc.font = { name: fontName, size: 10, bold: true, color: { argb: `FF${INK.black}` } };
        bhc.alignment = { horizontal: isAr ? 'right' : 'left', vertical: 'middle', indent: 1 };
        for (let c = 1; c <= colCount; c++) {
          ws.getCell(cursorRow, c).border = {
            top: { style: 'medium', color: { argb: `FF${INK.borderStrong}` } },
            bottom: { style: 'thin', color: { argb: `FF${INK.borderStrong}` } },
            left: c === 1 ? { style: 'medium', color: { argb: `FF${INK.borderStrong}` } } : undefined,
            right: c === colCount ? { style: 'medium', color: { argb: `FF${INK.borderStrong}` } } : undefined,
          };
        }
        cursorRow += 1;

        const bankRows = [
          [
            `${isAr ? 'اسم المستفيد:' : 'Beneficiary:'} ${bank.beneficiaryName || doc.senderName}`,
            bank.bankName ? `${isAr ? 'اسم البنك:' : 'Bank:'} ${bank.bankName}` : '',
          ]
            .filter(Boolean)
            .join('   |   '),
          [
            bank.iban ? `IBAN: ${formatIban(bank.iban)}` : '',
            bank.accountNumber ? `${isAr ? 'رقم الحساب:' : 'Account:'} ${bank.accountNumber}` : '',
            `${isAr ? 'مرجع التحويل:' : 'Transfer Ref:'} ${bank.transferRef || doc.refNumber}`,
            bank.paymentTerms ? `${isAr ? 'شروط السداد:' : 'Terms:'} ${bank.paymentTerms}` : '',
          ]
            .filter(Boolean)
            .join('   |   '),
        ];

        bankRows.forEach((line, bIdx) => {
          ws.mergeCells(cursorRow, 1, cursorRow, colCount);
          ws.getRow(cursorRow).height = 22;
          const bdc = ws.getCell(cursorRow, 1);
          bdc.value = line;
          bdc.font = {
            name: fontName,
            size: 9.5,
            bold: bIdx === 1,
            color: { argb: `FF${INK.black}` },
          };
          bdc.alignment = {
            horizontal: isAr ? 'right' : 'left',
            vertical: 'middle',
            indent: 1,
            wrapText: true,
          };
          const isLast = bIdx === bankRows.length - 1;
          for (let c = 1; c <= colCount; c++) {
            ws.getCell(cursorRow, c).border = {
              bottom: {
                style: isLast ? 'medium' : 'thin',
                color: { argb: `FF${isLast ? INK.borderStrong : INK.borderLight}` },
              },
              left: c === 1 ? { style: 'medium', color: { argb: `FF${INK.borderStrong}` } } : undefined,
              right: c === colCount ? { style: 'medium', color: { argb: `FF${INK.borderStrong}` } } : undefined,
            };
          }
          cursorRow += 1;
        });
        cursorRow += 1;
      }

      if (doc.signatures.length > 0) {
        const sigCount = doc.signatures.length;
        const span = Math.max(1, Math.floor(colCount / sigCount));
        ws.getRow(cursorRow).height = 22;
        ws.getRow(cursorRow + 1).height = 20;
        ws.getRow(cursorRow + 2).height = 28;
        for (let s = 0; s < sigCount; s++) {
          const startC = s * span + 1;
          const endC = s === sigCount - 1 ? colCount : (s + 1) * span;
          if (endC > startC) {
            ws.mergeCells(cursorRow, startC, cursorRow, endC);
            ws.mergeCells(cursorRow + 1, startC, cursorRow + 1, endC);
            ws.mergeCells(cursorRow + 2, startC, cursorRow + 2, endC);
          }
          const hCell = ws.getCell(cursorRow, startC);
          hCell.value = doc.signatures[s].role;
          hCell.font = { name: fontName, size: 9.5, bold: true, color: { argb: `FF${INK.muted}` } };
          hCell.alignment = { horizontal: 'center', vertical: 'middle' };

          const nCell = ws.getCell(cursorRow + 1, startC);
          nCell.value = doc.signatures[s].name || '';
          nCell.font = { name: fontName, size: 10, bold: true, color: { argb: `FF${INK.black}` } };
          nCell.alignment = { horizontal: 'center', vertical: 'middle' };

          const sCell = ws.getCell(cursorRow + 2, startC);
          sCell.value = '_______________________';
          sCell.font = { name: fontName, size: 10, color: { argb: `FF${INK.borderMed}` } };
          sCell.alignment = { horizontal: 'center', vertical: 'bottom' };
        }
      }
    }

    // Auto-calculate generous column widths
    table.columns.forEach((col, cIdx) => {
      let maxLen = col.label.length + 4;
      table.rows.forEach((r) => {
        const strVal = formatCellDisplay(r[col.key], col, doc.currency);
        maxLen = Math.max(maxLen, strVal.length + 3);
      });
      if (table.totalsRow && table.totalsRow[col.key] !== undefined) {
        const strVal = formatCellDisplay(table.totalsRow[col.key], col, doc.currency);
        maxLen = Math.max(maxLen, strVal.length + 4);
      }
      ws.getColumn(cIdx + 1).width = Math.min(44, Math.max(13, maxLen));
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, safeFilename(doc, 'xlsx'));
}

// =============================================================================
// 2. INK-SAVING WORD EXPORTER (Native .docx — Pure White & Letterhead-Ready)
// =============================================================================

export async function exportDocumentToLuxuryWord(doc: ReportDocumentData): Promise<void> {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    Document,
    Footer,
    Header,
    Packer,
    PageNumber,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;

  const isAr = doc.lang === 'ar';
  const isLetterhead = resolveLetterheadMode(doc);
  const font = 'Calibri';

  const makeRun = (
    text: string,
    opts?: { size?: number; bold?: boolean; color?: string; italics?: boolean; ltr?: boolean }
  ) =>
    new TextRun({
      text,
      font,
      size: opts?.size ?? 20, // half-points (20 = 10pt)
      bold: opts?.bold,
      italics: opts?.italics,
      color: opts?.color ?? INK.black,
      rightToLeft: opts?.ltr ? false : isAr,
    });

  const makePara = (
    runs: InstanceType<typeof TextRun>[],
    opts?: {
      align?: (typeof AlignmentType)[keyof typeof AlignmentType];
      spaceBefore?: number;
      spaceAfter?: number;
    }
  ) =>
    new Paragraph({
      bidirectional: isAr,
      alignment: opts?.align ?? (isAr ? AlignmentType.RIGHT : AlignmentType.LEFT),
      spacing: { before: opts?.spaceBefore ?? 60, after: opts?.spaceAfter ?? 80 },
      children: runs,
    });

  const cellMargins = { top: 90, bottom: 90, left: 120, right: 120 };
  const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: INK.borderLight };
  const medBorder = { style: BorderStyle.SINGLE, size: 6, color: INK.borderMed };
  const strongBorder = { style: BorderStyle.SINGLE, size: 12, color: INK.borderStrong };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: INK.white };

  const companyMetaParts = [
    doc.companyDetails?.crNumber
      ? `${crLabelOf(doc.companyDetails.crNumber, isAr)} ${doc.companyDetails.crNumber}`
      : '',
    doc.companyDetails?.vatNumber
      ? `${isAr ? 'الرقم الضريبي:' : 'VAT:'} ${doc.companyDetails.vatNumber}`
      : '',
    doc.companyDetails?.nationalAddress || '',
  ].filter(Boolean);

  // 1. Clean Monochrome Header (Zero Ink Fill — Respects Letterhead Mode)
  const mastheadTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: isAr,
    borders: {
      top: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
      bottom: strongBorder,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            margins: { top: 60, bottom: 120, left: 80, right: 80 },
            width: { size: 70, type: WidthType.PERCENTAGE },
            children: [
              ...(!isLetterhead
                ? [
                    makePara([makeRun(doc.senderName, { size: 22, bold: true, color: INK.black })], {
                      spaceBefore: 0,
                      spaceAfter: 25,
                    }),
                    ...(companyMetaParts.length > 0
                      ? [
                          makePara(
                            [makeRun(companyMetaParts.join('  ·  '), { size: 16, color: INK.muted })],
                            { spaceBefore: 0, spaceAfter: 40 }
                          ),
                        ]
                      : []),
                  ]
                : []),
              makePara([makeRun(doc.title, { size: 26, bold: true, color: INK.black })], {
                spaceBefore: 0,
                spaceAfter: 20,
              }),
              ...(doc.subtitle
                ? [
                    makePara([makeRun(doc.subtitle, { size: 17, color: INK.muted })], {
                      spaceBefore: 0,
                      spaceAfter: 0,
                    }),
                  ]
                : []),
            ],
          }),
          new TableCell({
            margins: { top: 80, bottom: 120, left: 100, right: 100 },
            width: { size: 30, type: WidthType.PERCENTAGE },
            borders: {
              top: medBorder,
              bottom: medBorder,
              left: medBorder,
              right: medBorder,
            },
            children: [
              makePara(
                [
                  makeRun(`${isAr ? 'المرجع:' : 'Ref:'} `, { size: 17, color: INK.muted }),
                  makeRun(doc.refNumber, { size: 18, bold: true, color: INK.black }),
                ],
                { align: isAr ? AlignmentType.LEFT : AlignmentType.RIGHT, spaceBefore: 0, spaceAfter: 40 }
              ),
              makePara(
                [
                  makeRun(`${isAr ? 'التاريخ:' : 'Date:'} `, { size: 17, color: INK.muted }),
                  makeRun(doc.issueDate, { size: 18, bold: true, color: INK.black }),
                ],
                { align: isAr ? AlignmentType.LEFT : AlignmentType.RIGHT, spaceBefore: 0, spaceAfter: 0 }
              ),
            ],
          }),
        ],
      }),
    ],
  });

  // 2. Metadata Info Grid (Pure White, Crisp Gridlines)
  const metaRows = [
    [
      isAr ? 'المشروع' : 'Project',
      doc.projectName,
      isAr ? 'رقم العقد' : 'Contract Ref',
      doc.quotationRef,
    ],
    ...(doc.recipientName
      ? [
          [
            isAr ? 'الموجّه إليه' : 'Addressed To',
            doc.recipientName,
            doc.phaseLabel ? (isAr ? 'نطاق المستخلص' : 'Claim Scope') : isAr ? 'التفاصيل' : 'Details',
            doc.phaseLabel || doc.recipientMeta || '—',
          ],
        ]
      : []),
  ];

  const metaTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: isAr,
    borders: {
      top: medBorder,
      bottom: medBorder,
      left: medBorder,
      right: medBorder,
      insideHorizontal: thinBorder,
      insideVertical: thinBorder,
    },
    rows: metaRows.map(
      (r) =>
        new TableRow({
          children: [
            new TableCell({
              margins: cellMargins,
              width: { size: 18, type: WidthType.PERCENTAGE },
              children: [
                makePara([makeRun(r[0], { size: 17, bold: true, color: INK.muted })], {
                  spaceBefore: 0,
                  spaceAfter: 0,
                }),
              ],
            }),
            new TableCell({
              margins: cellMargins,
              width: { size: 32, type: WidthType.PERCENTAGE },
              children: [
                makePara([makeRun(r[1], { size: 18, bold: true, color: INK.black })], {
                  spaceBefore: 0,
                  spaceAfter: 0,
                }),
              ],
            }),
            new TableCell({
              margins: cellMargins,
              width: { size: 18, type: WidthType.PERCENTAGE },
              children: [
                makePara([makeRun(r[2], { size: 17, bold: true, color: INK.muted })], {
                  spaceBefore: 0,
                  spaceAfter: 0,
                }),
              ],
            }),
            new TableCell({
              margins: cellMargins,
              width: { size: 32, type: WidthType.PERCENTAGE },
              children: [
                makePara([makeRun(r[3], { size: 18, bold: true, color: INK.black })], {
                  spaceBefore: 0,
                  spaceAfter: 0,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
    mastheadTable,
    makePara([makeRun('')], { spaceBefore: 40, spaceAfter: 40 }),
    metaTable,
  ];

  // 3. Formal Letter Salutation & Intro
  if (doc.category === 'letter') {
    if (doc.letterSalutation) {
      children.push(
        makePara([makeRun(doc.letterSalutation, { size: 22, bold: true, color: INK.black })], {
          spaceBefore: 160,
          spaceAfter: 60,
        })
      );
    }
    if (doc.letterIntro) {
      children.push(
        makePara([makeRun(doc.letterIntro, { size: 20, color: INK.dark })], {
          spaceBefore: 30,
          spaceAfter: 140,
        })
      );
    }
  }

  // 4. Executive KPI Summary Grid (2 cards per row, pure white, crisp borders)
  if (doc.kpis.length > 0) {
    const kpiSlice = doc.kpis.slice(0, 4);
    const kpiRows: InstanceType<typeof TableRow>[] = [];
    for (let i = 0; i < kpiSlice.length; i += 2) {
      const pair = kpiSlice.slice(i, i + 2);
      kpiRows.push(
        new TableRow({
          children: pair.map((k) => {
            const detailParas =
              k.lines && k.lines.length > 0
                ? k.lines.slice(0, 2).map((ln) =>
                    makePara(
                      [
                        makeRun(`${ln.label}: `, { size: 16, color: INK.muted }),
                        makeRun(ln.value, { size: 16, bold: true, color: INK.black }),
                      ],
                      {
                        align: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
                        spaceBefore: 20,
                        spaceAfter: 0,
                      }
                    )
                  )
                : k.subValue
                ? [
                    makePara([makeRun(k.subValue, { size: 16, color: INK.muted })], {
                      align: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      spaceBefore: 20,
                      spaceAfter: 0,
                    }),
                  ]
                : [];
            return new TableCell({
              columnSpan: pair.length === 1 ? 2 : 1,
              margins: { top: 120, bottom: 120, left: 150, right: 150 },
              width: { size: pair.length === 1 ? 100 : 50, type: WidthType.PERCENTAGE },
              children: [
                makePara([makeRun(k.label, { size: 17, bold: true, color: INK.muted })], {
                  align: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  spaceBefore: 0,
                  spaceAfter: 45,
                }),
                makePara([makeRun(k.value, { size: 26, bold: true, color: INK.black })], {
                  align: isAr ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  spaceBefore: 0,
                  spaceAfter: detailParas.length > 0 ? 45 : 0,
                }),
                ...detailParas,
              ],
            });
          }),
        })
      );
    }
    const kpiTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isAr,
      borders: {
        top: medBorder,
        bottom: medBorder,
        left: medBorder,
        right: medBorder,
        insideHorizontal: medBorder,
        insideVertical: medBorder,
      },
      rows: kpiRows,
    });
    children.push(makePara([makeRun('')], { spaceBefore: 60, spaceAfter: 40 }), kpiTable);
  }

  // 5. Structured Data Tables (Pure White, Crisp Accounting Borders)
  for (const table of doc.tables) {
    if (table.title) {
      children.push(
        makePara([makeRun(table.title, { size: 22, bold: true, color: INK.black })], {
          spaceBefore: 180,
          spaceAfter: 70,
        })
      );
    }

    const headerRow = new TableRow({
      tableHeader: true,
      children: table.columns.map(
        (col) =>
          new TableCell({
            margins: cellMargins,
            borders: {
              top: strongBorder,
              bottom: strongBorder,
              left: thinBorder,
              right: thinBorder,
            },
            children: [
              makePara([makeRun(col.label, { size: 18, bold: true, color: INK.black })], {
                align:
                  col.align === 'center'
                    ? AlignmentType.CENTER
                    : col.align === 'end'
                    ? isAr
                      ? AlignmentType.LEFT
                      : AlignmentType.RIGHT
                    : isAr
                    ? AlignmentType.RIGHT
                    : AlignmentType.LEFT,
                spaceBefore: 0,
                spaceAfter: 0,
              }),
            ],
          })
      ),
    });

    const bodyRows =
      table.rows.length === 0
        ? [
            new TableRow({
              children: [
                new TableCell({
                  columnSpan: table.columns.length,
                  margins: cellMargins,
                  children: [
                    makePara(
                      [
                        makeRun(isAr ? 'لا توجد بيانات مسجلة' : 'No records found', {
                          size: 18,
                          italics: true,
                          color: INK.muted,
                        }),
                      ],
                      { align: AlignmentType.CENTER, spaceBefore: 0, spaceAfter: 0 }
                    ),
                  ],
                }),
              ],
            }),
          ]
        : table.rows.map(
            (r) =>
              new TableRow({
                children: table.columns.map(
                  (col) =>
                    new TableCell({
                      margins: { top: 80, bottom: 80, left: 100, right: 100 },
                      children: [
                        makePara(
                          [
                            makeRun(formatCellDisplay(r[col.key], col, doc.currency), {
                              size: 18,
                              color: INK.dark,
                            }),
                          ],
                          {
                            align:
                              col.align === 'center'
                                ? AlignmentType.CENTER
                                : col.align === 'end'
                                ? isAr
                                  ? AlignmentType.LEFT
                                  : AlignmentType.RIGHT
                                : isAr
                                ? AlignmentType.RIGHT
                                : AlignmentType.LEFT,
                            spaceBefore: 0,
                            spaceAfter: 0,
                          }
                        ),
                      ],
                    })
                ),
              })
          );

    const allRows = [headerRow, ...bodyRows];

    if (table.totalsRow) {
      allRows.push(
        new TableRow({
          children: table.columns.map(
            (col) =>
              new TableCell({
                margins: cellMargins,
                borders: {
                  top: strongBorder,
                  bottom: { style: BorderStyle.DOUBLE, size: 8, color: INK.borderStrong },
                  left: thinBorder,
                  right: thinBorder,
                },
                children: [
                  makePara(
                    [
                      makeRun(formatCellDisplay(table.totalsRow?.[col.key], col, doc.currency), {
                        size: 19,
                        bold: true,
                        color: INK.black,
                      }),
                    ],
                    {
                      align:
                        col.align === 'center'
                          ? AlignmentType.CENTER
                          : col.align === 'end'
                          ? isAr
                            ? AlignmentType.LEFT
                            : AlignmentType.RIGHT
                          : isAr
                          ? AlignmentType.RIGHT
                          : AlignmentType.LEFT,
                      spaceBefore: 0,
                      spaceAfter: 0,
                    }
                  ),
                ],
              })
          ),
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: isAr,
        borders: {
          top: medBorder,
          bottom: medBorder,
          left: medBorder,
          right: medBorder,
          insideHorizontal: thinBorder,
          insideVertical: thinBorder,
        },
        rows: allRows,
      })
    );
  }

  // 6. Amount in Words (Crisp White Frame)
  if (doc.amountInWords) {
    const wordsTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isAr,
      borders: {
        top: medBorder,
        bottom: medBorder,
        left: medBorder,
        right: medBorder,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              margins: { top: 100, bottom: 100, left: 140, right: 140 },
              children: [
                makePara(
                  [
                    makeRun(isAr ? 'المبلغ كتابةً: ' : 'Amount in Words: ', {
                      size: 18,
                      bold: true,
                      color: INK.muted,
                    }),
                    makeRun(doc.amountInWords, { size: 19, bold: true, color: INK.black }),
                  ],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
          ],
        }),
      ],
    });
    children.push(makePara([makeRun('')], { spaceBefore: 90, spaceAfter: 30 }), wordsTable);
  }

  // 6B. Official Bank Transfer & Payment Details (Claim Reports Only — Crisp 2-Col Monochrome)
  const bank = doc.paymentBankDetails;
  if (bank && (bank.bankName || bank.beneficiaryName || bank.accountNumber || bank.iban)) {
    const headerMeta = [
      doc.companyDetails?.crNumber
        ? `${crLabelOf(doc.companyDetails.crNumber, isAr)} ${doc.companyDetails.crNumber}`
        : '',
      doc.companyDetails?.vatNumber
        ? `${isAr ? 'الرقم الضريبي:' : 'VAT:'} ${doc.companyDetails.vatNumber}`
        : '',
    ]
      .filter(Boolean)
      .join('  ·  ');

    const extraBottomParts = [
      bank.accountNumber && (bank.transferRef || doc.refNumber)
        ? `${isAr ? 'مرجع التحويل:' : 'Transfer Ref:'} ${bank.transferRef || doc.refNumber}`
        : '',
      bank.paymentTerms ? `${isAr ? 'شروط السداد:' : 'Payment Terms:'} ${bank.paymentTerms}` : '',
    ].filter(Boolean);

    const bankTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isAr,
      borders: {
        top: strongBorder,
        bottom: strongBorder,
        left: strongBorder,
        right: strongBorder,
        insideHorizontal: thinBorder,
        insideVertical: thinBorder,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 2,
              margins: { top: 80, bottom: 80, left: 140, right: 140 },
              borders: { bottom: strongBorder },
              children: [
                makePara(
                  [
                    makeRun(
                      isAr ? 'بيانات الدفع والتحويل البنكي' : 'Bank Transfer & Payment Details',
                      { size: 19, bold: true, color: INK.black }
                    ),
                    ...(headerMeta
                      ? [makeRun(`   (${headerMeta})`, { size: 16, color: INK.muted })]
                      : []),
                  ],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              children: [
                makePara(
                  [makeRun(isAr ? 'اسم المستفيد' : 'Beneficiary Name', { size: 16, bold: true, color: INK.muted })],
                  { spaceBefore: 0, spaceAfter: 25 }
                ),
                makePara(
                  [
                    makeRun(bank.beneficiaryName || doc.senderName, {
                      size: 19,
                      bold: true,
                      color: INK.black,
                    }),
                  ],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              children: [
                makePara(
                  [makeRun(isAr ? 'اسم البنك' : 'Bank Name', { size: 16, bold: true, color: INK.muted })],
                  { spaceBefore: 0, spaceAfter: 25 }
                ),
                makePara(
                  [makeRun(bank.bankName || '—', { size: 19, bold: true, color: INK.black })],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              children: [
                makePara(
                  [makeRun(isAr ? 'رقم الآيبان (IBAN)' : 'IBAN Number', { size: 16, bold: true, color: INK.muted })],
                  { spaceBefore: 0, spaceAfter: 25 }
                ),
                makePara(
                  [makeRun(formatIban(bank.iban), { size: 19, bold: true, color: INK.black, ltr: true })],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: cellMargins,
              children: [
                makePara(
                  [
                    makeRun(
                      bank.accountNumber
                        ? isAr
                          ? 'رقم الحساب البنكي'
                          : 'Account Number'
                        : isAr
                        ? 'مرجع التحويل'
                        : 'Transfer Reference',
                      { size: 16, bold: true, color: INK.muted }
                    ),
                  ],
                  { spaceBefore: 0, spaceAfter: 25 }
                ),
                makePara(
                  [
                    makeRun(bank.accountNumber || bank.transferRef || doc.refNumber, {
                      size: 19,
                      bold: true,
                      color: INK.black,
                      ltr: true,
                    }),
                  ],
                  { spaceBefore: 0, spaceAfter: 0 }
                ),
              ],
            }),
          ],
        }),
        ...(extraBottomParts.length > 0
          ? [
              new TableRow({
                children: [
                  new TableCell({
                    columnSpan: 2,
                    margins: { top: 70, bottom: 70, left: 140, right: 140 },
                    children: [
                      makePara(
                        [makeRun(extraBottomParts.join('   |   '), { size: 17, color: INK.dark })],
                        { spaceBefore: 0, spaceAfter: 0 }
                      ),
                    ],
                  }),
                ],
              }),
            ]
          : []),
      ],
    });
    children.push(makePara([makeRun('')], { spaceBefore: 90, spaceAfter: 30 }), bankTable);
  }

  if (doc.notes) {
    children.push(
      makePara(
        [
          makeRun(isAr ? 'ملاحظات: ' : 'Notes: ', { size: 19, bold: true, color: INK.muted }),
          makeRun(doc.notes, { size: 19, color: INK.dark }),
        ],
        { spaceBefore: 110, spaceAfter: 70 }
      )
    );
  }

  if (doc.letterClosing) {
    children.push(
      makePara([makeRun(doc.letterClosing, { size: 20, bold: true, color: INK.black })], {
        spaceBefore: 140,
        spaceAfter: 120,
      })
    );
  }

  // 7. Formal Signature Grid
  if (doc.signatures.length > 0) {
    const sigW = Math.floor(100 / doc.signatures.length);
    const sigTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isAr,
      borders: {
        top: medBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder,
      },
      rows: [
        new TableRow({
          children: doc.signatures.map(
            (sig) =>
              new TableCell({
                width: { size: sigW, type: WidthType.PERCENTAGE },
                margins: { top: 150, bottom: 90, left: 100, right: 100 },
                children: [
                  makePara([makeRun(sig.role, { size: 18, bold: true, color: INK.muted })], {
                    align: AlignmentType.CENTER,
                    spaceBefore: 0,
                    spaceAfter: sig.name ? 40 : 240,
                  }),
                  ...(sig.name
                    ? [
                        makePara([makeRun(sig.name, { size: 19, bold: true, color: INK.black })], {
                          align: AlignmentType.CENTER,
                          spaceBefore: 0,
                          spaceAfter: 180,
                        }),
                      ]
                    : []),
                  makePara([makeRun('________________________', { size: 18, color: INK.borderMed })], {
                    align: AlignmentType.CENTER,
                    spaceBefore: 0,
                    spaceAfter: 0,
                  }),
                ],
              })
          ),
        }),
      ],
    });
    children.push(makePara([makeRun('')], { spaceBefore: 100, spaceAfter: 30 }), sigTable);
  }

  const wordDoc = new Document({
    creator: doc.senderName,
    title: doc.title,
    description: doc.subtitle,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: isLetterhead ? Math.round(pageMarginsMm(true).top * 56.7) : 850,
              bottom: isLetterhead ? Math.round(pageMarginsMm(true).bottom * 56.7) : 850,
              left: 850,
              right: 850,
            },
          },
        },
        headers: isLetterhead
          ? undefined
          : {
              default: new Header({
                children: [
                  makePara(
                    [
                      makeRun(`${doc.projectName} · ${doc.refNumber}`, {
                        size: 16,
                        color: INK.muted,
                      }),
                    ],
                    {
                      align: isAr ? AlignmentType.LEFT : AlignmentType.RIGHT,
                      spaceBefore: 0,
                      spaceAfter: 0,
                    }
                  ),
                ],
              }),
            },
        footers: isLetterhead
          ? undefined
          : {
              default: new Footer({
                children: [
                  new Paragraph({
                    bidirectional: isAr,
                    alignment: AlignmentType.CENTER,
                    children: [
                      makeRun(`${doc.senderName}  ·  ${doc.issueDate}  ·  `, {
                        size: 16,
                        color: INK.muted,
                      }),
                      new TextRun({ children: [PageNumber.CURRENT], font, size: 16, color: INK.muted }),
                      makeRun(' / ', { size: 16, color: INK.muted }),
                      new TextRun({ children: [PageNumber.TOTAL_PAGES], font, size: 16, color: INK.muted }),
                    ],
                  }),
                ],
              }),
            },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(wordDoc);
  downloadBlob(blob, safeFilename(doc, 'docx'));
}
