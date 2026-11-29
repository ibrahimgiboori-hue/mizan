import React, { useState } from 'react';
import { t } from '../i18n';
import { Language, PartnerEntityType, PartnerProfile, PartnerRole } from '../types';
import { INPUT_CLS, LABEL_CLS, SlideDrawer } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';

interface QuickPartnerModalProps {
  open: boolean;
  role: PartnerRole;
  lang: Language;
  onClose: () => void;
  onSavePartner: (partner: PartnerProfile) => void;
}

export function QuickPartnerModal({
  open,
  role,
  lang,
  onClose,
  onSavePartner,
}: QuickPartnerModalProps) {
  const { toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  const [entityType, setEntityType] = useState<PartnerEntityType>(
    role === 'supplier' ? 'company' : 'individual'
  );
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [crNumber, setCrNumber] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [vatRegistered, setVatRegistered] = useState(role === 'supplier');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSavePartner({
      id: `partner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      entityType,
      name: trimmed,
      mobile: mobile.trim() || undefined,
      nationalId: entityType === 'individual' ? nationalId.trim() || undefined : undefined,
      crNumber: entityType === 'company' ? crNumber.trim() || undefined : undefined,
      vatRegistered,
    });
    toast(
      role === 'supplier'
        ? L(`تمت إضافة المورد "${trimmed}".`, `Added supplier "${trimmed}".`)
        : L(`تمت إضافة المقاول "${trimmed}".`, `Added contractor "${trimmed}".`)
    );
    setName('');
    setMobile('');
    setCrNumber('');
    setNationalId('');
    onClose();
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={role === 'supplier' ? t(lang, 'addNewPartnerSupplier') : t(lang, 'addNewPartnerContractor')}
      size="md"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <label className={LABEL_CLS}>{t(lang, 'entityTypeLabel')}</label>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setEntityType('company');
                setVatRegistered(true);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md ${
                entityType === 'company' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600'
              }`}
            >
              {t(lang, 'entityCompany')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEntityType('individual');
                setVatRegistered(false);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md ${
                entityType === 'individual' ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600'
              }`}
            >
              {t(lang, 'entityIndividual')}
            </button>
          </div>
        </div>

        <div>
          <label className={LABEL_CLS}>
            {entityType === 'company' ? t(lang, 'companyNameRequired') : t(lang, 'partnerNameRequired')}
          </label>
          <input
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              role === 'supplier'
                ? L('مثال: شركة التوريدات الهندسية', 'e.g. Gulf Materials Co.')
                : L('مثال: مؤسسة الإتقان للمقاولات', 'e.g. Al-Itqan Contracting')
            }
            className={INPUT_CLS}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>{t(lang, 'mobileOptional')}</label>
            <input
              type="text"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className={`${INPUT_CLS} font-mono-num`}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>
              {entityType === 'company' ? t(lang, 'crNumberOptional') : t(lang, 'nationalIdOptional')}
            </label>
            <input
              type="text"
              value={entityType === 'company' ? crNumber : nationalId}
              onChange={(e) =>
                entityType === 'company' ? setCrNumber(e.target.value) : setNationalId(e.target.value)
              }
              className={`${INPUT_CLS} font-mono-num`}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={vatRegistered}
            onChange={(e) => setVatRegistered(e.target.checked)}
            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
          />
          <span>{L('مسجّل في ضريبة القيمة المضافة (15%)', 'VAT Registered (15%)')}</span>
        </label>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="submit"
            className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            {t(lang, 'save')}
          </button>
        </div>
      </form>
    </SlideDrawer>
  );
}
