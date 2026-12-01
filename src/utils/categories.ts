import { CustodyStatus, Language, PaymentStatus, ScopeType, SupervisorStatus } from '../types';

export interface BilingualCategory {
  key: string;
  ar: string;
  en: string;
  aliases: string[];
}

export const STANDARD_EXPENSE_CATEGORIES: BilingualCategory[] = [
  {
    key: 'site_consumables',
    ar: 'مستهلكات موقع',
    en: 'Site Consumables',
    aliases: ['مستهلكات موقع', 'site consumables', 'consumables'],
  },
  {
    key: 'fuel_equipment',
    ar: 'وقود ومعدات',
    en: 'Fuel & Equipment',
    aliases: ['وقود ومعدات', 'fuel & equipment', 'fuel and equipment'],
  },
  {
    key: 'safety_ppe',
    ar: 'سلامة ومعدات وقاية',
    en: 'Safety & PPE',
    aliases: ['سلامة ومعدات وقاية', 'safety & ppe', 'safety', 'ppe'],
  },
  {
    key: 'lab_testing',
    ar: 'اختبارات معملية',
    en: 'Lab Testing',
    aliases: ['اختبارات معملية', 'lab testing', 'testing'],
  },
  {
    key: 'transport',
    ar: 'نقل ومواصلات',
    en: 'Transport',
    aliases: ['نقل ومواصلات', 'transport', 'transportation'],
  },
  {
    key: 'fuel',
    ar: 'وقود',
    en: 'Fuel',
    aliases: ['وقود', 'fuel'],
  },
  {
    key: 'meals',
    ar: 'إعاشة وضيافة',
    en: 'Meals & Hospitality',
    aliases: ['إعاشة وضيافة', 'meals & hospitality', 'meals'],
  },
  {
    key: 'tools',
    ar: 'أدوات وعدد',
    en: 'Tools',
    aliases: ['أدوات وعدد', 'tools'],
  },
  {
    key: 'maintenance',
    ar: 'صيانة',
    en: 'Maintenance',
    aliases: ['صيانة', 'maintenance'],
  },
  {
    key: 'gov_fees',
    ar: 'رسوم حكومية',
    en: 'Government Fees',
    aliases: ['رسوم حكومية', 'government fees', 'permits'],
  },
  {
    key: 'other',
    ar: 'أخرى',
    en: 'Other',
    aliases: ['أخرى', 'اخرى', 'other', 'misc'],
  },
];

/**
 * Translates any known expense category (whether saved in Arabic or English)
 * into the currently active display language. Unknown custom categories pass through untouched.
 */
export function localizeCategory(raw: string | undefined, lang: Language): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return lang === 'ar' ? 'أخرى' : 'Other';
  const low = trimmed.toLowerCase();
  const match = STANDARD_EXPENSE_CATEGORIES.find(
    (c) =>
      c.key === low ||
      c.ar.toLowerCase() === low ||
      c.en.toLowerCase() === low ||
      c.aliases.some((a) => a.toLowerCase() === low)
  );
  if (match) return lang === 'ar' ? match.ar : match.en;
  return trimmed;
}

export function getExpenseCategoryOptions(lang: Language): string[] {
  return STANDARD_EXPENSE_CATEGORIES.map((c) => (lang === 'ar' ? c.ar : c.en));
}

export function getBoqUnitOptions(lang: Language): string[] {
  return lang === 'ar'
    ? ['م²', 'م³', 'م.ط', 'عدد', 'طن', 'مقطوعية', 'نقطة', 'دور']
    : ['m²', 'm³', 'LM', 'No.', 'Ton', 'LS', 'Point', 'Floor'];
}

export function getMaterialUnitOptions(lang: Language): string[] {
  return lang === 'ar'
    ? ['كيس', 'حبة', 'طن', 'م³', 'م²', 'م.ط', 'كجم', 'علبة', 'برميل', 'لفة', 'لتر', 'شاحنة', 'رد', 'مقطوعية']
    : ['Bag', 'Piece', 'Ton', 'm³', 'm²', 'LM', 'Kg', 'Box', 'Drum', 'Roll', 'Liter', 'Load', 'LS'];
}

export function localizeScopeType(scope: ScopeType, lang: Language): string {
  if (scope === 'Labor Only') return lang === 'ar' ? 'مصنعية فقط' : 'Labor Only';
  return lang === 'ar' ? 'توريد وتركيب' : 'Supply & Install';
}

export function localizePaymentStatus(status: PaymentStatus, lang: Language): string {
  if (status === 'Paid in Full') return lang === 'ar' ? 'مسدد' : 'Paid';
  if (status === 'Partially Paid') return lang === 'ar' ? 'مسدد جزئياً' : 'Partial';
  return lang === 'ar' ? 'غير مسدد' : 'Unpaid';
}

export function localizeCustodyStatus(status: CustodyStatus, lang: Language): string {
  if (status === 'Active') return lang === 'ar' ? 'نشطة' : 'Active';
  if (status === 'Settled') return lang === 'ar' ? 'مصفاة' : 'Settled';
  return lang === 'ar' ? 'مرحّلة' : 'Carried Forward';
}

export function localizeSupervisorStatus(status: SupervisorStatus, lang: Language): string {
  if (status === 'active') return lang === 'ar' ? 'نشط' : 'Active';
  if (status === 'on_leave') return lang === 'ar' ? 'في إجازة' : 'On Leave';
  if (status === 'preliminary_cleared') {
    return lang === 'ar' ? 'تصفية مبدئية (عليه ذمة)' : 'Preliminary (Balance Due)';
  }
  return lang === 'ar' ? 'تم إخلاء الطرف نهائياً' : 'Final Clearance';
}

/** Expenses in this category are charged to the "other expenses" budget line, all others to petty cash. */
export function isOtherExpenseCategory(cat: string): boolean {
  const c = (cat || '').trim().toLowerCase();
  return c === 'أخرى' || c === 'اخرى' || c === 'other' || c === 'misc';
}
