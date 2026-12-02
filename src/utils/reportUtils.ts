import { Language, ProjectState, ReportFilter } from '../types';

export function buildDynamicReportTitle(
  reportNumber: 1 | 2 | 3 | 4,
  state: ProjectState,
  filter: ReportFilter,
  lang: Language
): string {
  const projectName =
    lang === 'ar'
      ? state.projectInfo.projectNameAr
      : state.projectInfo.projectNameEn;
  const boq = filter.boqItemId
    ? state.boqItems.find((b) => b.id === filter.boqItemId)
    : undefined;

  let datePart = '';
  if (filter.specificDate) {
    datePart =
      lang === 'ar'
        ? `بتاريخ ${filter.specificDate}`
        : `on ${filter.specificDate}`;
  } else if (filter.dateFrom && filter.dateTo) {
    datePart =
      lang === 'ar'
        ? `للفترة من ${filter.dateFrom} حتى ${filter.dateTo}`
        : `for ${filter.dateFrom} to ${filter.dateTo}`;
  } else if (filter.dateFrom) {
    datePart =
      lang === 'ar'
        ? `من تاريخ ${filter.dateFrom}`
        : `from ${filter.dateFrom}`;
  } else if (filter.dateTo) {
    datePart =
      lang === 'ar'
        ? `حتى تاريخ ${filter.dateTo}`
        : `until ${filter.dateTo}`;
  }

  const parts: string[] = [];

  if (reportNumber === 1) {
    if (boq) {
      parts.push(
        lang === 'ar'
          ? `جدول الكميات والهوامش للبند: ${boq.itemCode}`
          : `BOQ & Profitability - ${boq.itemCode}`
      );
    } else {
      parts.push(
        lang === 'ar'
          ? 'جدول الكميات والهوامش'
          : 'BOQ & Profitability'
      );
    }
    if (filter.subcontractorName) {
      parts.push(
        lang === 'ar'
          ? `المقاول: ${filter.subcontractorName}`
          : `Contractor: ${filter.subcontractorName}`
      );
    }
    if (filter.supplierName) {
      parts.push(
        lang === 'ar'
          ? `المورد: ${filter.supplierName}`
          : `Supplier: ${filter.supplierName}`
      );
    }
    parts.push(projectName);
  } else if (reportNumber === 2) {
    if (filter.subcontractorName) {
      parts.push(
        lang === 'ar'
          ? `متابعة إنجاز المقاول: ${filter.subcontractorName}`
          : `Progress of Contractor: ${filter.subcontractorName}`
      );
    } else {
      parts.push(
        lang === 'ar'
          ? 'متابعة إنجاز المقاولين'
          : 'Subcontractors Progress'
      );
    }
    if (boq) {
      parts.push(lang === 'ar' ? `البند ${boq.itemCode}` : `Item ${boq.itemCode}`);
    }
    parts.push(projectName);
    if (datePart) parts.push(datePart);
  } else if (reportNumber === 3) {
    if (filter.supplierName) {
      parts.push(
        lang === 'ar'
          ? `متابعة توريد المورد: ${filter.supplierName}`
          : `Supply Ledger - ${filter.supplierName}`
      );
    } else {
      parts.push(
        lang === 'ar'
          ? 'متابعة التوريد وسداد الموردين'
          : 'Material Supply & Payments'
      );
    }
    if (boq) {
      parts.push(lang === 'ar' ? `البند ${boq.itemCode}` : `Item ${boq.itemCode}`);
    }
    parts.push(projectName);
    if (datePart) parts.push(datePart);
  } else {
    const sup = state.projectInfo.siteSupervisor?.trim();
    parts.push(
      sup
        ? lang === 'ar'
          ? `متابعة عهد المشرف: ${sup}`
          : `Petty Cash - ${sup}`
        : lang === 'ar'
        ? 'متابعة العهد والمصروفات'
        : 'Petty Cash & Expenses'
    );
    parts.push(projectName);
    if (datePart) parts.push(datePart);
  }

  return parts.filter(Boolean).join(' - ');
}

export function matchesDateFilter(date: string, filter: ReportFilter): boolean {
  if (filter.specificDate && date !== filter.specificDate) return false;
  if (filter.dateFrom && date < filter.dateFrom) return false;
  if (filter.dateTo && date > filter.dateTo) return false;
  return true;
}

