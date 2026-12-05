import { useEffect, useState } from 'react';
import { ContractTerms, Language, ProjectInfo, ProjectState } from '../types';
import { getContractTerms } from '../utils/calculations';
import { todayLocal } from '../utils/date';
import { SlideDrawer } from './ui/ArchitecturalKit';
import { NumberInput } from './ui/NumberInput';

interface ContractTermsDrawerProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSave: (info: ProjectInfo) => void;
}

const INPUT =
  'w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600';
const LABEL = 'block text-xs font-semibold text-slate-700 mb-1';

export function ContractTermsDrawer({ open, state, lang, onClose, onSave }: ContractTermsDrawerProps) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const [draft, setDraft] = useState<ContractTerms>(() => getContractTerms(state));
  const [startDate, setStartDate] = useState(state.projectInfo.startDate);

  useEffect(() => {
    if (open) {
      setDraft(getContractTerms(state));
      setStartDate(state.projectInfo.startDate);
    }
  }, [open, state]);

  const firstEntryDate = [
    ...state.progressMeasurements.map((x) => x.date),
    ...state.supplyDeliveries.map((x) => x.date),
    ...state.pettyCashCustodies.map((x) => x.date),
    ...(state.directExpenses ?? []).map((x) => x.date),
    ...(state.clientReceipts ?? []).map((x) => x.date),
    ...(state.subcontractorPayments ?? []).map((x) => x.date),
  ]
    .filter(Boolean)
    .sort()[0];
  const startTooLate = Boolean(startDate && firstEntryDate && startDate > firstEntryDate);

  const numProps = (key: keyof ContractTerms, max?: number) => ({
    min: 0,
    max,
    step: 'any' as const,
    inputMode: 'decimal' as const,
    value: String(draft[key] as number),
    onChange: (e: { target: { value: string } }) => {
      const v = Math.max(0, Number(e.target.value) || 0);
      setDraft((d) => ({ ...d, [key]: max !== undefined ? Math.min(max, v) : v }));
    },
    className: INPUT,
  });

  const currency = state.projectInfo.currency || 'SAR';

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={L('بيانات وشروط العقد', 'Contract Details & Terms')}
      size="lg"
    >
      <form
        className="p-6 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (startTooLate) return;
          onSave({ ...state.projectInfo, startDate, contractTerms: draft });
          onClose();
        }}
      >
        <label className="block sm:w-1/3">
          <span className={LABEL}>{L('تاريخ بداية المشروع', 'Project start date')}</span>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={INPUT} />
        </label>
        {startTooLate && (
          <p className="text-xs text-red-700">
            {L(
              `توجد حركات مسجلة بتاريخ ${firstEntryDate} قبل هذا التاريخ.`,
              `There are entries dated ${firstEntryDate}, before this date.`
            )}
          </p>
        )}

        <fieldset className="space-y-3">
          <legend className="t-sub mb-2">{L('العميل', 'Client')}</legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={LABEL}>{L('محتجزات الضمان %', 'Retention %')}</span>
              <NumberInput {...numProps('clientRetentionPct', 100)} />
            </label>
            <label>
              <span className={LABEL}>{L(`الدفعة المقدمة المستلمة (${currency})`, `Advance received (${currency})`)}</span>
              <NumberInput {...numProps('advanceReceivedInclVat')} />
            </label>
            <label>
              <span className={LABEL}>{L('نسبة الاسترداد من كل مستخلص %', 'Recovery per certificate %')}</span>
              <NumberInput {...numProps('advanceRecoveryPct', 100)} disabled={draft.advanceReceivedInclVat <= 0} />
            </label>
            {draft.advanceReceivedInclVat > 0 && (
              <label>
                <span className={LABEL}>{L('تاريخ استلام الدفعة المقدمة', 'Advance received on')}</span>
                <input
                  type="date"
                  value={draft.advanceReceivedDate ?? startDate}
                  max={todayLocal()}
                  onChange={(e) => setDraft((d) => ({ ...d, advanceReceivedDate: e.target.value || undefined }))}
                  className={INPUT}
                />
              </label>
            )}
          </div>
          {draft.advanceReceivedInclVat > 0 && draft.advanceRecoveryPct <= 0 && (
            <p className="text-xs text-amber-700">
              {L('حدد نسبة استرداد الدفعة المقدمة، وإلا لن تُخصم من المستخلصات.', 'Set a recovery %, otherwise the advance is never deducted.')}
            </p>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="t-sub mb-2">{L('مقاولو الباطن', 'Subcontractors')}</legend>
          <label className="block sm:w-1/3">
            <span className={LABEL}>{L('محتجزات الضمان %', 'Retention %')}</span>
            <NumberInput {...numProps('subcontractorRetentionPct', 100)} />
          </label>
        </fieldset>

        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input
            type="checkbox"
            checked={draft.retentionReleased}
            onChange={(e) => setDraft((d) => ({ ...d, retentionReleased: e.target.checked }))}
            className="w-4 h-4 accent-teal-700"
          />
          {L('تم الاستلام — المحتجزات أصبحت مستحقة', 'Handover done — retentions are now due')}
        </label>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            {L('إلغاء', 'Cancel')}
          </button>
          <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
            {L('حفظ', 'Save')}
          </button>
        </div>
      </form>
    </SlideDrawer>
  );
}
