import { Building2, Plus, User, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  Language,
  PartnerEntityType,
  PartnerProfile,
  PartnerRole,
  ProjectState,
} from '../types';
import { findPartnerProfile, getKnownPartnerNames } from '../utils/partners';

interface PartnerPickerProps {
  state: ProjectState;
  lang: Language;
  role: PartnerRole;
  value: string;
  onChange: (name: string) => void;
  onSavePartner: (partner: PartnerProfile) => void;
  required?: boolean;
  placeholder?: string;
  compact?: boolean;
  allowEmpty?: boolean;
}

export function PartnerPicker({
  state,
  lang,
  role,
  value,
  onChange,
  onSavePartner,
  required = false,
  placeholder,
  compact = false,
  allowEmpty = true,
}: PartnerPickerProps) {
  const [creating, setCreating] = useState(false);
  const [entityType, setEntityType] = useState<PartnerEntityType>('company');
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [mobile, setMobile] = useState('');
  const [crNumber, setCrNumber] = useState('');
  const [contactPersonName, setContactPersonName] = useState('');
  const [contactPersonPhone, setContactPersonPhone] = useState('');
  const [nameError, setNameError] = useState(false);
  // Only the name is needed to continue; the rest can be completed later
  const [showMore, setShowMore] = useState(false);

  const knownNames = useMemo(() => {
    const list = getKnownPartnerNames(state, role);
    if (value.trim() && !list.includes(value.trim())) {
      return [value.trim(), ...list];
    }
    return list;
  }, [state, role, value]);

  const addLabel =
    role === 'subcontractor'
      ? t(lang, 'addNewPartnerContractor')
      : t(lang, 'addNewPartnerSupplier');

  const resetForm = () => {
    setEntityType('company');
    setName('');
    setNationalId('');
    setMobile('');
    setCrNumber('');
    setContactPersonName('');
    setContactPersonPhone('');
    setNameError(false);
  };

  const handleSaveNew = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      return;
    }
    const partner: PartnerProfile = {
      id: `partner-${role === 'subcontractor' ? 'sub' : 'sup'}-${Date.now()}`,
      role,
      entityType,
      name: trimmed,
      ...(entityType === 'individual'
        ? {
            nationalId: nationalId.trim() || undefined,
            mobile: mobile.trim() || undefined,
          }
        : {
            crNumber: crNumber.trim() || undefined,
            contactPersonName: contactPersonName.trim() || undefined,
            contactPersonPhone: contactPersonPhone.trim() || undefined,
          }),
    };
    onSavePartner(partner);
    onChange(trimmed);
    resetForm();
    setCreating(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <select
          required={required && !creating}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={
            compact
              ? 'flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-teal-600'
              : 'flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600'
          }
        >
          {allowEmpty && (
            <option value="">{placeholder ?? t(lang, 'selectFromListPlaceholder')}</option>
          )}
          {knownNames.map((n) => {
            const prof = findPartnerProfile(state, role, n);
            const suffix = prof
              ? ` (${
                  prof.entityType === 'individual'
                    ? t(lang, 'entityIndividual')
                    : lang === 'ar'
                    ? 'منشأة'
                    : 'Company'
                })`
              : '';
            return (
              <option key={n} value={n}>
                {n}
                {suffix}
              </option>
            );
          })}
        </select>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          title={addLabel}
          className={
            compact
              ? 'inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap shrink-0'
              : 'inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0'
          }
        >
          {creating ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {!compact && <span>{lang === 'ar' ? 'جديد' : 'New'}</span>}
        </button>
      </div>

      {creating && (
        <div className="p-3 bg-white border border-teal-200 rounded-lg space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-teal-900">{addLabel}</span>
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setEntityType('individual')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                  entityType === 'individual'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="w-3 h-3" />
                <span>{t(lang, 'entityIndividual')}</span>
              </button>
              <button
                type="button"
                onClick={() => setEntityType('company')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                  entityType === 'company'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3 h-3" />
                <span>{t(lang, 'entityCompany')}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
              {entityType === 'individual'
                ? t(lang, 'partnerNameRequired')
                : t(lang, 'companyNameRequired')}{' '}
              <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (e.target.value.trim()) setNameError(false);
              }}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveNew();
                }
              }}
              className={`w-full px-2.5 py-1.5 text-xs bg-white border rounded-md focus:outline-none focus:ring-1 focus:ring-teal-600 ${
                nameError ? 'border-red-500' : 'border-slate-300'
              }`}
            />
          </div>

          {!showMore ? (
            <button
              type="button"
              onClick={() => setShowMore(true)}
              className="text-[11px] font-semibold text-teal-700 hover:text-teal-900"
            >
              {lang === 'ar' ? 'بيانات إضافية' : 'More details'}
            </button>
          ) : entityType === 'individual' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  {t(lang, 'nationalIdOptional')}
                </label>
                <input
                  type="text"
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  {t(lang, 'mobileOptional')}
                </label>
                <input
                  type="text"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  {t(lang, 'crNumberOptional')}
                </label>
                <input
                  type="text"
                  value={crNumber}
                  onChange={(e) => setCrNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  {t(lang, 'contactPersonNameOptional')}
                </label>
                <input
                  type="text"
                  value={contactPersonName}
                  onChange={(e) => setContactPersonName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">
                  {t(lang, 'contactPersonPhoneOptional')}
                </label>
                <input
                  type="text"
                  value={contactPersonPhone}
                  onChange={(e) => setContactPersonPhone(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono-num"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setCreating(false);
              }}
              className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="button"
              onClick={handleSaveNew}
              className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md"
            >
              {t(lang, 'saveAndSelectPartner')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
