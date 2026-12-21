import {
  Building2,
  Camera,
  Check,
  Download,
  FlaskConical,
  GitCompare,
  History,
  Landmark,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Printer,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatLocalDateTime, toLocalDateString } from '../utils/date';
import { parseBackupFile } from '../utils/storage';
import { useFeedback } from './ui/Feedback';
import { t } from '../i18n';
import {
  AuditCategory,
  AuditLogEntry,
  CompanyProfile,
  Language,
  ProjectSnapshot,
  ProjectState,
  WorkspaceData,
} from '../types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  formatCurrency,
  round2,
} from '../utils/calculations';
import { sanitizeCompanyCode } from '../utils/serials';
import { HeaderAction, INPUT_CLS, LABEL_CLS, SectionHeader } from './ui/ArchitecturalKit';
import { readLogoFile, useBrand } from './ui/Brand';
import { DEFAULT_LETTERHEAD_MARGINS, normalizeLetterheadMargins } from '../utils/printLayout';
import { NumberInput } from './ui/NumberInput';

interface AuditLogModuleProps {
  state: ProjectState;
  lang: Language;
  snapshots: ProjectSnapshot[];
  auditLogs: AuditLogEntry[];
  companyProfile?: CompanyProfile;
  onSaveCompanyProfile: (profile: CompanyProfile) => void;
  onOpenSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshot: ProjectSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onClearAuditLog: () => void;
  onWipeAll?: () => void;
  canDeleteProject?: boolean;
  onDeleteCurrentProject?: () => void;
  workspace: WorkspaceData;
  saveStatusText: string;
  onDownloadBackup: () => void;
  onRestoreBackup: (ws: WorkspaceData) => void;
  onAddProjects: (ws: WorkspaceData) => void;
  demos?: Array<{ key: string; title: string; description: string; exists: boolean }>;
  onOpenDemo?: (key: string) => void;
  onResetDemo?: (key: string) => void;
  onOpenAllQaDemos?: () => void;
}

export function AuditLogModule({
  state,
  lang,
  snapshots,
  auditLogs,
  companyProfile,
  onSaveCompanyProfile,
  onOpenSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onClearAuditLog,
  onWipeAll,
  canDeleteProject = false,
  onDeleteCurrentProject,
  workspace,
  saveStatusText,
  onDownloadBackup,
  onRestoreBackup,
  onAddProjects,
  demos = [],
  onOpenDemo,
  onResetDemo,
  onOpenAllQaDemos,
}: AuditLogModuleProps) {
  const { confirm, toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const currency = state.projectInfo.currency || 'SAR';
  const [compareSnapshotId, setCompareSnapshotId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AuditCategory>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Company & Payment Profile form state
  const [cpTradeAr, setCpTradeAr] = useState(
    companyProfile?.tradeNameAr ?? state.projectInfo.companyNameAr ?? ''
  );
  const [cpTradeEn, setCpTradeEn] = useState(
    companyProfile?.tradeNameEn ?? state.projectInfo.companyNameEn ?? ''
  );
  const [cpCode, setCpCode] = useState(companyProfile?.companyCode || 'ARK');
  const [cpCr, setCpCr] = useState(companyProfile?.crNumber ?? '');
  const [cpVat, setCpVat] = useState(companyProfile?.vatNumber ?? '');
  const [cpAddress, setCpAddress] = useState(companyProfile?.nationalAddress ?? '');
  const [cpGm, setCpGm] = useState(companyProfile?.generalManager ?? '');
  const [cpBank, setCpBank] = useState(companyProfile?.bankName ?? '');
  const [cpBeneficiary, setCpBeneficiary] = useState(companyProfile?.beneficiaryName ?? '');
  const [cpAccount, setCpAccount] = useState(companyProfile?.accountNumber ?? '');
  const [cpIban, setCpIban] = useState(companyProfile?.iban ?? '');
  const [cpLhTop, setCpLhTop] = useState<number>(companyProfile?.letterheadTopMm ?? DEFAULT_LETTERHEAD_MARGINS.topMm);
  const [cpLhBottom, setCpLhBottom] = useState<number>(companyProfile?.letterheadBottomMm ?? DEFAULT_LETTERHEAD_MARGINS.bottomMm);
  const [cpSavedFlash, setCpSavedFlash] = useState(false);

  useEffect(() => {
    if (!companyProfile) return;
    setCpTradeAr(companyProfile.tradeNameAr ?? '');
    setCpTradeEn(companyProfile.tradeNameEn ?? '');
    setCpCode(companyProfile.companyCode || 'ARK');
    setCpCr(companyProfile.crNumber ?? '');
    setCpVat(companyProfile.vatNumber ?? '');
    setCpAddress(companyProfile.nationalAddress ?? '');
    setCpGm(companyProfile.generalManager ?? '');
    setCpBank(companyProfile.bankName ?? '');
    setCpBeneficiary(companyProfile.beneficiaryName ?? '');
    setCpAccount(companyProfile.accountNumber ?? '');
    setCpIban(companyProfile.iban ?? '');
    setCpLhTop(companyProfile.letterheadTopMm ?? DEFAULT_LETTERHEAD_MARGINS.topMm);
    setCpLhBottom(companyProfile.letterheadBottomMm ?? DEFAULT_LETTERHEAD_MARGINS.bottomMm);
  }, [companyProfile]);

  const normalizeMarginsForSave = () => {
    const m = normalizeLetterheadMargins({ topMm: cpLhTop, bottomMm: cpLhBottom });
    return { letterheadTopMm: m.topMm, letterheadBottomMm: m.bottomMm };
  };
  const logoInputRef = useRef<HTMLInputElement>(null);
  const { logoUrl, isCustom: hasCustomLogo } = useBrand();
  const saveLogo = (logoDataUrl: string | undefined) => {
    onSaveCompanyProfile({
      tradeNameAr: cpTradeAr.trim(),
      tradeNameEn: cpTradeEn.trim(),
      companyCode: sanitizeCompanyCode(cpCode),
      crNumber: cpCr.trim(),
      vatNumber: cpVat.trim(),
      nationalAddress: cpAddress.trim(),
      generalManager: cpGm.trim(),
      bankName: cpBank.trim(),
      beneficiaryName: cpBeneficiary.trim() || cpTradeAr.trim(),
      accountNumber: cpAccount.trim(),
      iban: cpIban.toUpperCase().replace(/\s+/g, ''),
      logoDataUrl,
      ...normalizeMarginsForSave(),
    });
  };
  const handleLogoChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      toast(L('اختر صورة PNG أو JPG أو SVG.', 'Choose a PNG, JPG or SVG image.'), { type: 'error' });
      return;
    }
    try {
      saveLogo(await readLogoFile(file));
    } catch {
      toast(L('تعذّرت قراءة الصورة.', 'Could not read the image.'), { type: 'error' });
    }
  };

  const handleCompanySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = sanitizeCompanyCode(cpCode);
    const cleanedIban = cpIban.toUpperCase().replace(/\s+/g, '');
    onSaveCompanyProfile({
      tradeNameAr: cpTradeAr.trim(),
      tradeNameEn: cpTradeEn.trim(),
      companyCode: cleanedCode,
      crNumber: cpCr.trim(),
      vatNumber: cpVat.trim(),
      nationalAddress: cpAddress.trim(),
      generalManager: cpGm.trim(),
      bankName: cpBank.trim(),
      beneficiaryName: cpBeneficiary.trim() || cpTradeAr.trim(),
      accountNumber: cpAccount.trim(),
      iban: cleanedIban,
      logoDataUrl: companyProfile?.logoDataUrl,
      ...normalizeMarginsForSave(),
    });
    setCpCode(cleanedCode);
    setCpIban(cleanedIban);
    setCpSavedFlash(true);
    window.setTimeout(() => setCpSavedFlash(false), 2200);
  };


  // Compute live summary for snapshot comparison
  const liveSummary = useMemo(() => {
    const metrics = computeAllBoqMetrics(state);
    const petty = computePettyCashSummary(state);
    const totalSellInclVat = round2(metrics.reduce((s, m) => s + m.totalSellInclVat, 0));
    const totalDirectCostInclVat = round2(
      metrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0)
    );
    return {
      totalSellInclVat,
      totalDirectCostInclVat,
      expectedProfitInclVat: round2(metrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)),
      boqCount: state.boqItems.length,
      supplyCount: state.supplyDeliveries.length,
      activeCustodyRemaining: petty.activeCustodyRemaining,
    };
  }, [state]);

  const comparedSnapshot = snapshots.find((s) => s.id === compareSnapshotId);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      const entryDate = toLocalDateString(new Date(entry.timestamp));
      if (dateFrom && entryDate < dateFrom) return false;
      if (dateTo && entryDate > dateTo) return false;
      if (q) {
        const hay = `${entry.summaryAr} ${entry.summaryEn} ${entry.entityRef ?? ''} ${
          entry.amountFormatted ?? ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, categoryFilter, dateFrom, dateTo, searchQuery]);

  const categoryLabels: Record<AuditCategory, string> = {
    project: t(lang, 'catProject'),
    boq: t(lang, 'catBoq'),
    supply: t(lang, 'catSupply'),
    equipment: lang === 'ar' ? 'المعدات' : 'Equipment',
    payment: t(lang, 'catPayment'),
    progress: t(lang, 'catProgress'),
    petty_cash: t(lang, 'catPettyCash'),
    snapshot: t(lang, 'catSnapshot'),
    excel: t(lang, 'catExcel'),
  };

  const categoryStyles: Record<AuditCategory, string> = {
    project: 'bg-slate-100 text-slate-700 border-slate-200',
    boq: 'bg-teal-50 text-teal-800 border-teal-200',
    supply: 'bg-amber-50 text-amber-800 border-amber-200',
    equipment: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    payment: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    progress: 'bg-sky-50 text-sky-800 border-sky-200',
    petty_cash: 'bg-orange-50 text-orange-800 border-orange-200',
    snapshot: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    excel: 'bg-slate-100 text-slate-800 border-slate-300',
  };

  const formatDateTime = formatLocalDateTime;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t(lang, 'auditTitle')}
        meta={
          <>
            <span className="font-mono-num font-semibold text-teal-800">
              {snapshots.length} {lang === 'ar' ? 'نسخة محفوظة' : 'snapshots'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {auditLogs.length} {lang === 'ar' ? 'حدث مسجل' : 'events'}
            </span>
          </>
        }
        actions={
          <>
            {canDeleteProject && onDeleteCurrentProject && (
              <HeaderAction icon={Trash2} tone="danger" onClick={onDeleteCurrentProject} label={t(lang, 'deleteCurrentProject')} />
            )}
            {onWipeAll && (
              <HeaderAction
                icon={RotateCcw}
                tone="danger"
                onClick={onWipeAll}
                label={lang === 'ar' ? 'مسح كل البيانات' : 'Erase all data & start over'}
              />
            )}
          </>
        }
        primary={<HeaderAction icon={Camera} tone="primary" onClick={onOpenSaveSnapshot} label={t(lang, 'saveSnapshotBtn')} />}
      />

      {/* Company Commercial Profile & Bank Transfer Details */}
      <form
        onSubmit={handleCompanySubmit}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-3.5 h-3.5 text-teal-700" />
            <h3 className="t-section">
              {L('بيانات الشركة والبنك', 'Company Identity & Bank Payment Details')}
            </h3>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
          >
            {cpSavedFlash && <Check className="w-3.5 h-3.5" />}
            <span>{cpSavedFlash ? L('تم الحفظ', 'Saved') : L('حفظ بيانات الشركة', 'Save Company Details')}</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Company logo */}
          <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
            <div className="w-20 h-20 rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2 shrink-0">
              <img src={logoUrl} alt="" className="max-w-full max-h-full object-contain" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">{L('شعار الشركة', 'Company logo')}</div>
              <div className="flex flex-wrap items-center gap-x-5">
                <HeaderAction
                  icon={Upload}
                  tone="primary"
                  onClick={() => logoInputRef.current?.click()}
                  label={hasCustomLogo ? L('تغيير الشعار', 'Change logo') : L('رفع شعار', 'Upload logo')}
                />
                {hasCustomLogo && (
                  <HeaderAction icon={RotateCcw} onClick={() => saveLogo(undefined)} label={L('الشعار الأصلي', 'Original logo')} />
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoChosen}
                className="hidden"
              />
            </div>
          </div>

          {/* Commercial Identity */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('الاسم التجاري (بالعربية)', 'Trade Name (Arabic)')}</label>
              <input
                type="text"
                value={cpTradeAr}
                onChange={(e) => setCpTradeAr(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('الاسم التجاري بالإنجليزية', 'Trade Name (English — Optional)')}</label>
              <input
                type="text"
                value={cpTradeEn}
                onChange={(e) => setCpTradeEn(e.target.value)}
                placeholder="Arkan Contracting Co."
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('اختصار الشركة للترقيم', 'Serial Prefix Code')}</label>
              <input
                type="text"
                maxLength={6}
                value={cpCode}
                onChange={(e) => setCpCode(e.target.value.toUpperCase())}
                placeholder="ARK"
                className={`${INPUT_CLS} font-mono-num uppercase`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>
                {L('السجل التجاري / الرقم الموحد', 'CR / Unified National No.')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={cpCr}
                onChange={(e) => setCpCr(e.target.value)}
                placeholder="7042008503"
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('الرقم الضريبي (VAT)', 'VAT Number')}</label>
              <input
                type="text"
                dir="ltr"
                value={cpVat}
                onChange={(e) => setCpVat(e.target.value)}
                placeholder="300XXXXXXXXX003"
                className={`${INPUT_CLS} font-mono-num`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('المدير العام', 'General Manager')}</label>
              <input
                type="text"
                value={cpGm}
                onChange={(e) => setCpGm(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div className="md:col-span-3">
              <label className={LABEL_CLS}>{L('العنوان الوطني', 'National Address')}</label>
              <input
                type="text"
                value={cpAddress}
                onChange={(e) => setCpAddress(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </div>

          {/* Pre-printed letterhead safe area */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Printer className="w-3.5 h-3.5 text-teal-700" />
              <span>{L('الورق المروّس', 'Letterhead paper')}</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className={LABEL_CLS}>{L('الترويسة (مم)', 'Header space at top (mm)')}</label>
                <NumberInput value={cpLhTop} onChange={(e) => setCpLhTop(Number(e.target.value) || 0)} className={`${INPUT_CLS} font-mono-num`} />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('التذييل (مم)', 'Footer space at bottom (mm)')}</label>
                <NumberInput value={cpLhBottom} onChange={(e) => setCpLhBottom(Number(e.target.value) || 0)} className={`${INPUT_CLS} font-mono-num`} />
              </div>
            </div>
          </div>

          {/* Bank / Payment Details */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Landmark className="w-3.5 h-3.5 text-teal-700" />
              <span>{L('بيانات التحويل البنكي', 'Bank Transfer & Payment Details')}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>{L('اسم البنك', 'Bank Name')}</label>
                <input
                  type="text"
                  value={cpBank}
                  onChange={(e) => setCpBank(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('اسم المستفيد', 'Beneficiary Name')}</label>
                <input
                  type="text"
                  value={cpBeneficiary}
                  onChange={(e) => setCpBeneficiary(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('رقم الحساب البنكي', 'Bank Account Number')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={cpAccount}
                  onChange={(e) => setCpAccount(e.target.value)}
                  placeholder="00000000000000"
                  className={`${INPUT_CLS} font-mono-num`}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('رقم الآيبان (IBAN)', 'IBAN Number')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={cpIban}
                  onChange={(e) => setCpIban(e.target.value.toUpperCase())}
                  placeholder="SA00 0000 0000 0000 0000 0000"
                  className={`${INPUT_CLS} font-mono-num uppercase`}
                />
              </div>
            </div>
          </div>

        </div>
      </form>

      {/* Built-in demo projects */}
      {onOpenDemo && demos.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-3.5 h-3.5 text-teal-700" />
              <h3 className="t-section">{L('المشاريع التجريبية', 'Demo projects')}</h3>
            </div>
            {onOpenAllQaDemos && (
              <HeaderAction
                icon={FlaskConical}
                tone="primary"
                onClick={onOpenAllQaDemos}
                label={L('إضافة كل مشاريع التجربة الـ 5', 'Add all 5 QA projects')}
              />
            )}
          </div>
          <ul className="divide-y divide-slate-200">
            {demos.map((demo) => (
              <li key={demo.key} className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{demo.title}</div>
                  <p className="text-xs text-slate-500 mt-0.5">{demo.description}</p>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  {demo.exists && onResetDemo && (
                    <HeaderAction icon={RotateCcw} onClick={() => onResetDemo(demo.key)} label={L('إعادته لحالته الأصلية', 'Reset it')} />
                  )}
                  <HeaderAction
                    icon={FlaskConical}
                    tone="primary"
                    onClick={() => onOpenDemo(demo.key)}
                    label={demo.exists ? L('فتح', 'Open') : L('إضافة', 'Add')}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Backup & storage health */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
          <h3 className="t-section">{L('النسخ الاحتياطي', 'Backup & Storage')}</h3>
        </div>
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2 text-sm text-slate-700">
            <p className="leading-relaxed">
              {L(
                'نزّل نسخة احتياطية بشكل دوري واحفظها في مكان آمن.',
                'Download a backup regularly and keep it somewhere safe.'
              )}
            </p>
            <ul className="text-xs text-slate-600 space-y-1">
              <li>
                {L('حالة الحفظ', 'Save status')}: <strong>{saveStatusText}</strong>
              </li>
              <li>
                {L('آخر نسخة احتياطية', 'Last backup')}:{' '}
                <strong>{workspace.lastBackupAt ? formatLocalDateTime(workspace.lastBackupAt) : L('لم تُنزّل بعد', 'never')}</strong>
              </li>
              <li>
                {L('المشاريع في النسخة', 'Projects in backup')}: <strong>{workspace.projects.length}</strong> ·{' '}
                {L('دليل الموردين والمقاولين', 'Partners')}: <strong>{workspace.partners.length}</strong>
              </li>
            </ul>
          </div>
          <div className="flex flex-col gap-2.5 lg:items-end">
            <button
              type="button"
              onClick={onDownloadBackup}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg w-full lg:w-72"
            >
              <Download className="w-4 h-4" />
              {L('تنزيل نسخة احتياطية', 'Download Backup')}
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  onRestoreBackup(await parseBackupFile(file));
                } catch {
                  toast(L('ملف النسخة الاحتياطية غير صالح.', 'Invalid backup file.'), { type: 'error' });
                }
              }}
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg w-full lg:w-72"
            >
              <Upload className="w-4 h-4" />
              {L('استعادة نسخة احتياطية', 'Restore Backup')}
            </button>
            <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg w-full lg:w-72 cursor-pointer">
              <Upload className="w-4 h-4" />
              {L('إضافة مشروع من ملف', 'Add project from file')}
              <input
                type="file"
                accept=".json,application/json"
                data-add-project=""
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    onAddProjects(await parseBackupFile(file));
                  } catch {
                    toast(L('ملف المشروع غير صالح.', 'Invalid project file.'), { type: 'error' });
                  }
                }}
              />
            </label>
            <p className="text-[11px] text-slate-500 lg:w-72">
              {L('تشمل جميع المشاريع واللقطات ودليل الموردين والمقاولين.', 'Includes all projects, snapshots, and partners.')}
            </p>
          </div>
        </div>
      </div>

      {/* Saved Snapshots Manager */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="t-section">
            {t(lang, 'snapshotsSectionTitle')} ({snapshots.length})
          </h3>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{t(lang, 'noSnapshots')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 text-start">{t(lang, 'snapshotName')}</th>
                  <th className="py-3 px-4 text-start">{t(lang, 'snapshotCreatedAt')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'contractRevenue')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'estimatedDirectCost')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'expectedProfit')}</th>
                  <th className="py-3 px-4 text-end">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshots.map((snap) => {
                  const isComparing = compareSnapshotId === snap.id;
                  return (
                    <tr key={snap.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{snap.name}</div>
                        <div className="text-xs text-slate-500">
                          {snap.summary.quotationRef} · {snap.summary.boqCount}{' '}
                          {lang === 'ar' ? 'بند' : 'BOQ'} · {snap.summary.supplyCount}{' '}
                          {lang === 'ar' ? 'توريد' : 'Deliveries'}
                          {snap.note ? ` · ${snap.note}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(snap.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                        {formatCurrency(snap.summary.totalSellInclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end font-mono-num whitespace-nowrap">
                        {formatCurrency(snap.summary.totalDirectCostInclVat, currency)}
                      </td>
                      <td
                        className={`py-3 px-4 text-end font-mono-num font-semibold whitespace-nowrap ${
                          snap.summary.expectedProfitInclVat >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(snap.summary.expectedProfitInclVat, currency)}
                      </td>
                      <td className="py-3 px-4 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              setCompareSnapshotId(isComparing ? null : snap.id)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <GitCompare className="w-3.5 h-3.5" />
                            <span>
                              {isComparing
                                ? t(lang, 'hideComparison')
                                : t(lang, 'compareWithLive')}
                            </span>
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirm({
                                title: L(`استعادة اللقطة "${snap.name}"؟`, `Restore "${snap.name}"?`),
                                message: L(
                                  'ستُستبدل بيانات المشروع الحالية بهذه اللقطة، مع حفظ نسخة من الوضع الحالي قبل الاستبدال.',
                                  'Current project data will be replaced. An automatic snapshot of the current state is saved first.'
                                ),
                                confirmLabel: t(lang, 'restoreSnapshot'),
                              });
                              if (ok) onRestoreSnapshot(snap);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t(lang, 'restoreSnapshot')}</span>
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirm({
                                title: L(`حذف اللقطة "${snap.name}"؟`, `Delete "${snap.name}"?`),
                                confirmLabel: L('حذف', 'Delete'),
                                danger: true,
                              });
                              if (ok) {
                                if (isComparing) setCompareSnapshotId(null);
                                onDeleteSnapshot(snap.id);
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                            aria-label={t(lang, 'delete')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Snapshot vs Live Comparison Drawer */}
        {comparedSnapshot && (
          <div className="p-5 bg-slate-50 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div className="t-sub">
                {t(lang, 'compareWithLive')}: {comparedSnapshot.name}
              </div>
              <button
                onClick={() => setCompareSnapshotId(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                {t(lang, 'hideComparison')}
              </button>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 text-start">{t(lang, 'description')}</th>
                    <th className="py-2 px-3 text-end">{t(lang, 'snapshotValue')}</th>
                    <th className="py-2 px-3 text-end">{t(lang, 'liveValue')}</th>
                    <th className="py-2 px-3 text-end">{t(lang, 'difference')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-num">
                  {[
                    {
                      label: t(lang, 'contractRevenue'),
                      snapVal: comparedSnapshot.summary.totalSellInclVat,
                      liveVal: liveSummary.totalSellInclVat,
                      isCurrency: true,
                    },
                    {
                      label: t(lang, 'estimatedDirectCost'),
                      snapVal: comparedSnapshot.summary.totalDirectCostInclVat,
                      liveVal: liveSummary.totalDirectCostInclVat,
                      isCurrency: true,
                    },
                    {
                      label: `${t(lang, 'expectedProfit')} (${t(lang, 'exclVat')})`,
                      snapVal: comparedSnapshot.summary.expectedProfitInclVat,
                      liveVal: liveSummary.expectedProfitInclVat,
                      isCurrency: true,
                    },
                    {
                      label: t(lang, 'activeCustodyBalance'),
                      snapVal: comparedSnapshot.summary.activeCustodyRemaining,
                      liveVal: liveSummary.activeCustodyRemaining,
                      isCurrency: true,
                    },
                  ].map((row) => {
                    const diff = round2(row.liveVal - row.snapVal);
                    return (
                      <tr key={row.label}>
                        <td className="py-2 px-3 font-sans font-medium text-slate-800">
                          {row.label}
                        </td>
                        <td className="py-2 px-3 text-end">
                          {formatCurrency(row.snapVal, currency)}
                        </td>
                        <td className="py-2 px-3 text-end font-semibold">
                          {formatCurrency(row.liveVal, currency)}
                        </td>
                        <td
                          className={`py-2 px-3 text-end font-bold ${
                            diff === 0
                              ? 'text-slate-500'
                              : diff > 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {diff > 0 ? `+${formatCurrency(diff, currency)}` : formatCurrency(diff, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Activity Log Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-teal-700" />
              <h3 className="t-section">
                {t(lang, 'activityLogSectionTitle')} ({filteredLogs.length})
              </h3>
            </div>
            {auditLogs.length > 0 && (
              <button
                onClick={async () => {
                  const ok = await confirm({
                    title: L('مسح سجل النشاط بالكامل؟', 'Clear the whole activity log?'),
                    message: L('السجل هو أثر كل التعديلات المالية. ننصح بتصدير المشروع إلى Excel قبل مسحه.', 'The log is your audit trail. Export to Excel first.'),
                    confirmLabel: L('مسح السجل', 'Clear log'),
                    danger: true,
                  });
                  if (ok) onClearAuditLog();
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t(lang, 'clearAuditLog')}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchActivity')}
                className="w-full ps-9 pe-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | AuditCategory)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">{t(lang, 'allCategories')}</option>
              {(Object.keys(categoryLabels) as AuditCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {categoryLabels[cat]}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={t(lang, 'filterDateFrom')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label={t(lang, 'filterDateTo')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">{t(lang, 'noData')}</div>
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50/70"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border rounded-md whitespace-nowrap shrink-0 ${
                      categoryStyles[log.category]
                    }`}
                  >
                    {categoryLabels[log.category]}
                  </span>
                  <div>
                    <div className="text-sm text-slate-900">
                      {lang === 'ar' ? log.summaryAr : log.summaryEn}
                    </div>
                    <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                      {formatDateTime(log.timestamp)}
                      {log.serialNo ? ` · ${log.serialNo}` : ''}
                      {log.entityRef && log.entityRef !== log.serialNo ? ` · ${log.entityRef}` : ''}
                    </div>
                  </div>
                </div>
                {log.amountFormatted && (
                  <div className="text-xs font-mono-num font-bold text-slate-800 whitespace-nowrap shrink-0">
                    {log.amountFormatted}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
