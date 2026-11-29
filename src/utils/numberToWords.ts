import { Language } from '../types';

const AR_ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const AR_TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const AR_HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function arUnder1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(AR_HUNDREDS[h]);
  if (rem > 0) {
    if (rem < 20) {
      parts.push(AR_ONES[rem]);
    } else {
      const ones = rem % 10;
      const tens = Math.floor(rem / 10);
      if (ones > 0) {
        parts.push(`${AR_ONES[ones]} و${AR_TENS[tens]}`);
      } else {
        parts.push(AR_TENS[tens]);
      }
    }
  }
  return parts.join(' و');
}

function arGroup(val: number, singular: string, dual: string, plural: string, accusative: string): string {
  if (val === 0) return '';
  if (val === 1) return singular;
  if (val === 2) return dual;
  const mod100 = val % 100;
  if (mod100 >= 3 && mod100 <= 10) return `${arUnder1000(val)} ${plural}`;
  return `${arUnder1000(val)} ${accusative}`;
}

function intToArabic(num: number): string {
  if (num === 0) return 'صفر';
  const billions = Math.floor(num / 1_000_000_000);
  const millions = Math.floor((num % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((num % 1_000_000) / 1_000);
  const rest = num % 1_000;

  const parts: string[] = [];
  if (billions > 0) parts.push(arGroup(billions, 'مليار', 'ملياران', 'مليارات', 'مليار'));
  if (millions > 0) parts.push(arGroup(millions, 'مليون', 'مليونان', 'ملايين', 'مليون'));
  if (thousands > 0) parts.push(arGroup(thousands, 'ألف', 'ألفان', 'آلاف', 'ألفاً'));
  if (rest > 0) parts.push(arUnder1000(rest));

  return parts.join(' و');
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function enUnder1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(`${EN_ONES[h]} Hundred`);
  if (rem > 0) {
    if (rem < 20) parts.push(EN_ONES[rem]);
    else {
      const tens = EN_TENS[Math.floor(rem / 10)];
      const ones = rem % 10;
      parts.push(ones > 0 ? `${tens}-${EN_ONES[ones]}` : tens);
    }
  }
  return parts.join(' ');
}

function intToEnglish(num: number): string {
  if (num === 0) return 'Zero';
  const scales = ['', 'Thousand', 'Million', 'Billion'];
  const parts: string[] = [];
  let n = num;
  let scaleIdx = 0;
  while (n > 0 && scaleIdx < scales.length) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const label = enUnder1000(chunk);
      parts.unshift(scales[scaleIdx] ? `${label} ${scales[scaleIdx]}` : label);
    }
    n = Math.floor(n / 1000);
    scaleIdx += 1;
  }
  return parts.join(' ');
}

const CURRENCY_LABELS: Record<
  string,
  { arMain: string; arSub: string; enMain: string; enSub: string }
> = {
  SAR: { arMain: 'ريال سعودي', arSub: 'هللة', enMain: 'Saudi Riyals', enSub: 'Halalas' },
  AED: { arMain: 'درهم إماراتي', arSub: 'فلس', enMain: 'UAE Dirhams', enSub: 'Fils' },
  KWD: { arMain: 'دينار كويتي', arSub: 'فلس', enMain: 'Kuwaiti Dinars', enSub: 'Fils' },
  QAR: { arMain: 'ريال قطري', arSub: 'درهم', enMain: 'Qatari Riyals', enSub: 'Dirhams' },
  USD: { arMain: 'دولار أمريكي', arSub: 'سنت', enMain: 'US Dollars', enSub: 'Cents' },
  EUR: { arMain: 'يورو', arSub: 'سنت', enMain: 'Euros', enSub: 'Cents' },
  EGP: { arMain: 'جنيه مصري', arSub: 'قرش', enMain: 'Egyptian Pounds', enSub: 'Piastres' },
};

export function amountToWords(amount: number, currency: string, lang: Language): string {
  const abs = Math.abs(Number.isFinite(amount) ? amount : 0);
  const intPart = Math.floor(abs);
  const fracPart = Math.round((abs - intPart) * 100);
  const safeInt = fracPart === 100 ? intPart + 1 : intPart;
  const safeFrac = fracPart === 100 ? 0 : fracPart;
  const cur = CURRENCY_LABELS[currency.toUpperCase()] ?? {
    arMain: currency,
    arSub: 'جزء',
    enMain: currency,
    enSub: 'Cents',
  };

  if (lang === 'ar') {
    const main = `${intToArabic(safeInt)} ${cur.arMain}`;
    const frac = safeFrac > 0 ? ` و${intToArabic(safeFrac)} ${cur.arSub}` : '';
    const negPrefix = amount < 0 ? 'سالب ' : '';
    return `فقط ${negPrefix}${main}${frac} لا غير`;
  }

  const main = `${intToEnglish(safeInt)} ${cur.enMain}`;
  const frac = safeFrac > 0 ? ` and ${intToEnglish(safeFrac)} ${cur.enSub}` : '';
  const negPrefix = amount < 0 ? 'Minus ' : '';
  return `Only ${negPrefix}${main}${frac}`;
}
