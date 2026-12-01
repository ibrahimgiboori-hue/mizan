import {
  Building2,
  Camera,
  Check,
  Download,
  FlaskConical,
  GitCompare,
  HardDrive,
  History,
  Landmark,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatLocalDateTime, toLocalDateString } from '../utils/date';
import { estimateStorage, parseBackupFile } from '../utils/storage';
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
import { formatSerialDateStamp, sanitizeCompanyCode } from '../utils/serials';
import { INPUT_CLS, LABEL_CLS, SectionHeader } from './ui/ArchitecturalKit';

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
  demoExists?: boolean;
  onOpenDemo?: () => void;
  onResetDemo?: () => void;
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
  demoExists = false,
  onOpenDemo,
  onResetDemo,
}: AuditLogModuleProps) {
  const { confirm, toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<{ usedMb: number; quotaMb: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    estimateStorage().then(setUsage);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, [workspace]);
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
  }, [companyProfile]);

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
    });
    setCpCode(cleanedCode);
    setCpIban(cleanedIban);
    setCpSavedFlash(true);
    window.setTimeout(() => setCpSavedFlash(false), 2200);
  };

  const todayStamp = formatSerialDateStamp();
  const previewCode = sanitizeCompanyCode(cpCode);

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
              <button
                onClick={onDeleteCurrentProject}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t(lang, 'deleteCurrentProject')}</span>
              </button>
            )}
            {onWipeAll && (
              <button
                onClick={onWipeAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'مسح كل البيانات والبدء من الصفر' : 'Erase all data & start over'}</span>
              </button>
            )}

            <button
              onClick={onOpenSaveSnapshot}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4" />
              <span>{t(lang, 'saveSnapshotBtn')}</span>
            </button>
          </>
        }
      />

      {/* Company Commercial Profile & Bank Transfer Details */}
      <form
        onSubmit={handleCompanySubmit}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              {L('بيانات الشركة وبيانات التحويل البنكي', 'Company Identity & Bank Payment Details')}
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
          {/* Commercial Identity */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className={LABEL_CLS}>{L('الاسم التجاري (بالعربية)', 'Trade Name (Arabic)')}</label>
              <input
                type="text"
                value={cpTradeAr}
                onChange={(e) => setCpTradeAr(e.target.value)}
                placeholder={L('مثال: شركة أركان للمقاولات', 'e.g. Arkan Contracting Co.')}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{L('الاسم التجاري (بالإنجليزية — اختياري)', 'Trade Name (English — Optional)')}</label>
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
                {L('السجل التجاري / الرقم الوطني الموحد', 'CR / Unified National No.')}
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
                placeholder={L('الاسم الكامل للاعتماد والتوقيع', 'Full name for approval signature')}
                className={INPUT_CLS}
              />
            </div>
            <div className="md:col-span-3">
              <label className={LABEL_CLS}>{L('العنوان الوطني', 'National Address')}</label>
              <input
                type="text"
                value={cpAddress}
                onChange={(e) => setCpAddress(e.target.value)}
                placeholder={L('المدينة، الحي، الشارع، الرمز البريدي', 'City, District, Street, Postal Code')}
                className={INPUT_CLS}
              />
            </div>
          </div>

          {/* Bank / Payment Details */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Landmark className="w-4 h-4 text-teal-700" />
              <span>{L('بيانات الدفع والتحويل البنكي', 'Bank Transfer & Payment Details')}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={LABEL_CLS}>{L('اسم البنك', 'Bank Name')}</label>
                <input
                  type="text"
                  value={cpBank}
                  onChange={(e) => setCpBank(e.target.value)}
                  placeholder={L('مثال: مصرف الراجحي / البنك الأهلي', 'e.g. Al Rajhi Bank / SNB')}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{L('اسم المستفيد', 'Beneficiary Name')}</label>
                <input
                  type="text"
                  value={cpBeneficiary}
                  onChange={(e) => setCpBeneficiary(e.target.value)}
                  placeholder={L('الاسم المطابق للحساب البنكي', 'Exact bank account holder name')}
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

          {/* Serial Numbering Convention Preview */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">
              {L('نمط الترقيم الموحد:', 'Serial Format:')}
            </span>
            <span>
              {L('المشاريع', 'Projects')}:{' '}
              <strong className="font-mono-num text-teal-800">{previewCode}-PRJ-{todayStamp}-0001</strong>
            </span>
            <span>
              {L('المطالبات / التوريد / الدفعات', 'Claims / Supply / Pay')}:{' '}
              <strong className="font-mono-num text-slate-700">CLM-{todayStamp}-0001</strong>
            </span>
            <span>
              {L('العمليات الداخلية', 'Internal Ops')}:{' '}
              <strong className="font-mono-num text-slate-700">TXN-{todayStamp}-0001</strong>
            </span>
          </div>
        </div>
      </form>

      {/* Built-in demo project */}
      {onOpenDemo && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">{L('المشروع التجريبي', 'Demo project')}</h3>
          </div>
          <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <p className="text-sm text-slate-700 leading-relaxed max-w-3xl">
              {L(
                'مبنى إداري لشركة الأفق القابضة بقيمة 10 ملايين ريال، من 1 يناير إلى 1 ديسمبر 2026: عشرة بنود، دفعة مقدمة ومحتجزات ضمان، موردون ومقاولو باطن، معدات وعُهد، أمر تغيير، ارتفاع أسعار، وتأخر في دفعات المالك. يُضاف بجانب مشاريعك ولا يغيّر بياناتك، ويمكن إعادته لحالته الأصلية في أي وقت لمتابعة أثر التحديثات عليه.',
                'A 10M SAR office building, 1 Jan – 1 Dec 2026: ten items, advance and retention, suppliers and subcontractors, equipment and petty cash, a variation order, price rises and a late owner payment. Added beside your projects without touching them; reset it any time to see how updates affect it.'
              )}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
              >
                {demoExists ? L('فتح المشروع التجريبي', 'Open the demo project') : L('إضافة المشروع التجريبي', 'Add the demo project')}
              </button>
              {demoExists && onResetDemo && (
                <button
                  type="button"
                  onClick={onResetDemo}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {L('إعادته لحالته الأصلية', 'Reset it')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Backup & storage health */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">{L('النسخ الاحتياطي', 'Backup & Storage')}</h3>
        </div>
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2 text-sm text-slate-700">
            <p className="leading-relaxed">
              {L(
                'البيانات محفوظة تلقائياً في هذا المتصفح على هذا الجهاز. مسح بيانات المتصفح أو تغيير الجهاز يفقدها، لذلك نزّل نسخة احتياطية بشكل دوري واحفظها في Google Drive أو بريدك.',
                'Data is saved automatically in this browser on this device. Clearing browser data or switching devices loses it — download a backup regularly and keep it in Drive or email.'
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
                {L('دليل الشركاء', 'Partners')}: <strong>{workspace.partners.length}</strong>
              </li>
              {usage && (
                <li className="flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5" />
                  {L('المساحة المستخدمة', 'Storage used')}: <span className="font-mono-num">{usage.usedMb} MB</span>
                  {usage.quotaMb > 0 && <span className="font-mono-num"> / {usage.quotaMb} MB</span>}
                </li>
              )}
              {persisted !== null && (
                <li>
                  {persisted
                    ? L('✓ المتصفح لن يحذف البيانات تلقائياً عند امتلاء الجهاز.', '✓ Browser will not evict this data automatically.')
                    : L('المتصفح قد يحذف البيانات عند امتلاء الجهاز — النسخ الاحتياطي مهم.', 'Browser may evict data under storage pressure — keep backups.')}
                </li>
              )}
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
            <p className="text-[11px] text-slate-500 lg:w-72">
              {L('تشمل جميع المشاريع واللقطات ودليل الشركاء.', 'Includes all projects, snapshots, and partners.')}
            </p>
          </div>
        </div>
      </div>

      {/* Saved Snapshots Manager */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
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
                                  'ستُستبدل بيانات المشروع الحالية بهذه اللقطة. سنحفظ نسخة تلقائية من الوضع الحالي أولاً لتقدر ترجع لها.',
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
              <div className="text-xs font-bold text-slate-800">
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
                      label: `${t(lang, 'contractRevenue')} (${t(lang, 'inclVat')})`,
                      snapVal: comparedSnapshot.summary.totalSellInclVat,
                      liveVal: liveSummary.totalSellInclVat,
                      isCurrency: true,
                    },
                    {
                      label: `${t(lang, 'estimatedDirectCost')} (${t(lang, 'inclVat')})`,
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
              <History className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">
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
