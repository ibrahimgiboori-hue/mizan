/**
 * Unified Serial Number Generator for Mizan.
 *
 * Conventions:
 * - Projects (with company code):       ARK-PRJ-YYYY-MMDD-0001
 * - Operational records & reports:      <TYPE>-YYYY-MMDD-0001
 *     SUP = Supply delivery
 *     EQP = Equipment rental
 *     PRG = Progress measurement
 *     PAY = Payment disbursement
 *     CLM = Client financial claim (Receivable)
 *     REC = Recovery / back-charge claim (Receivable from contractor/supplier)
 *     STL = Payable notice / account statement (Payable to contractor/supplier)
 *     RPT = Operational / analytical report
 * - Internal operations / transactions: TXN-YYYY-MMDD-0001
 */

export type SerialKind =
  | 'project'
  | 'supply'
  | 'rfq'
  | 'order'
  | 'equipment'
  | 'progress'
  | 'payment'
  | 'claim'
  | 'recovery'
  | 'payable'
  | 'report'
  | 'internal';

const KIND_PREFIX: Record<Exclude<SerialKind, 'project'>, string> = {
  supply: 'SUP',
  rfq: 'RFQ',
  order: 'PO',
  equipment: 'EQP',
  progress: 'PRG',
  payment: 'PAY',
  claim: 'CLM',
  recovery: 'REC',
  payable: 'STL',
  report: 'RPT',
  internal: 'TXN',
};

/**
 * Formats a YYYY-MM-DD (or Date) into `YYYY-MMDD` (e.g. `2026-1128`).
 */
export function formatSerialDateStamp(dateInput?: string | Date): string {
  if (typeof dateInput === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateInput.trim());
    if (m) return `${m[1]}-${m[2]}${m[3]}`;
  }
  const d = dateInput instanceof Date ? dateInput : new Date();
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}${da}`;
}

export function sanitizeCompanyCode(raw?: string): string {
  const cleaned = (raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return cleaned || 'ARK';
}

/**
 * Generates the next unique sequential serial number for the given kind & date.
 * Scans `existingRefs` so same-day or total sequence numbers never collide.
 */
export function generateSerial(
  kind: SerialKind,
  existingRefs: Array<string | undefined | null> = [],
  dateInput?: string | Date,
  companyCode?: string
): string {
  const stamp = formatSerialDateStamp(dateInput);
  const head =
    kind === 'project'
      ? `${sanitizeCompanyCode(companyCode)}-PRJ-${stamp}-`
      : `${KIND_PREFIX[kind]}-${stamp}-`;

  let maxSeq = 0;
  for (const ref of existingRefs) {
    if (!ref) continue;
    const trimmed = ref.trim().toUpperCase();
    if (trimmed.startsWith(head)) {
      const tail = trimmed.slice(head.length);
      const n = parseInt(tail, 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  // If no same-day serial matches yet, still avoid confusing resets on projects by
  // checking max trailing 4-digit sequence across projects if desired; otherwise start at 0001 per day.
  if (kind === 'project' && maxSeq === 0) {
    const projHead = `${sanitizeCompanyCode(companyCode)}-PRJ-`;
    for (const ref of existingRefs) {
      if (!ref) continue;
      const trimmed = ref.trim().toUpperCase();
      if (trimmed.startsWith(projHead)) {
        const m = /-(\d{4})$/.exec(trimmed);
        if (m) {
          const n = parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
        }
      }
    }
  }

  return `${head}${String(maxSeq + 1).padStart(4, '0')}`;
}
