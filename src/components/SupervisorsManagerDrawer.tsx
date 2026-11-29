import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Palmtree,
  Plus,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  Language,
  ProjectState,
  SiteSupervisor,
  SupervisorClearancePayload,
  SupervisorStatus,
} from '../types';
import { expenseInclVat, formatCurrency, round2 } from '../utils/calculations';
import { localizeSupervisorStatus } from '../utils/categories';
import { todayLocal } from '../utils/date';
import { INPUT_CLS, LABEL_CLS, SlideDrawer } from './ui/ArchitecturalKit';
import { useFeedback } from './ui/Feedback';

interface SupervisorsManagerDrawerProps {
  open: boolean;
  state: ProjectState;
  lang: Language;
  onClose: () => void;
  onSaveSupervisor: (sup: SiteSupervisor) => void;
  onClearSupervisor: (payload: SupervisorClearancePayload) => void;
}

export function getAllProjectSupervisors(state: ProjectState): SiteSupervisor[] {
  const list = [...(state.supervisors ?? [])];
  const known = new Set(list.map((s) => s.name.trim()));
  const primary = state.projectInfo.siteSupervisor.trim();
  if (primary && !known.has(primary)) {
    known.add(primary);
    list.unshift({
      id: `supv-primary`,
      name: primary,
      status: 'active',
      joinedDate: state.projectInfo.startDate || todayLocal(),
    });
  }
  for (const c of state.pettyCashCustodies) {
    const n = c.supervisorName.trim();
    if (n && !known.has(n)) {
      known.add(n);
      list.push({
        id: `supv-cust-${c.id}`,
        name: n,
        status: 'active',
        joinedDate: c.date || todayLocal(),
      });
    }
  }
  return list;
}

export function SupervisorsManagerDrawer({
  open,
  state,
  lang,
  onClose,
  onSaveSupervisor,
  onClearSupervisor,
}: SupervisorsManagerDrawerProps) {
  const { toast } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const currency = state.projectInfo.currency || 'SAR';
  const vatRate = state.projectInfo.vatRate ?? 0.15;

  const supervisors = useMemo(() => getAllProjectSupervisors(state), [state]);
  const activeSupervisors = supervisors.filter((s) => s.status === 'active');

  // Add new supervisor state
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newMobile, setNewMobile] = useState('');

  // Clearance wizard state
  const [clearingSup, setClearingSup] = useState<SiteSupervisor | null>(null);
  const [clearanceType, setClearanceType] = useState<'preliminary' | 'final_return' | 'final_transfer'>('preliminary');
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [transferTarget, setTransferTarget] = useState('');
  const [clearanceDate, setClearanceDate] = useState(todayLocal());
  const [clearanceNotes, setClearanceNotes] = useState('');

  const supervisorMetrics = (sup: SiteSupervisor) => {
    const supName = sup.name.trim();
    const custodies = state.pettyCashCustodies.filter(
      (c) => c.supervisorName.trim() === supName
    );
    const active = custodies.filter((c) => c.status === 'Active');
    const activeIssued = round2(active.reduce((s, c) => s + c.issuedAmountInclVat, 0));
    const activeSpent = round2(
      state.pettyCashExpenses
        .filter((e) => active.some((c) => c.id === e.custodyId))
        .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
    );
    const activeRemaining = round2(Math.max(0, activeIssued - activeSpent));
    const carried = round2(
      custodies
        .filter((c) => c.status === 'Carried Forward')
        .reduce((s, c) => s + c.carriedForwardAmountInclVat, 0)
    );
    const computedHeld = round2(activeRemaining + carried);
    const totalCashHeld =
      sup.status === 'preliminary_cleared' && (sup.outstandingDebtInclVat ?? 0) > 0.01
        ? round2(Math.max(computedHeld, sup.outstandingDebtInclVat ?? 0))
        : computedHeld;
    const totalAllSpent = round2(
      state.pettyCashExpenses
        .filter((e) => custodies.some((c) => c.id === e.custodyId))
        .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
    );
    return {
      totalCustodies: custodies.length,
      activeCount: active.length,
      activeIssued,
      activeSpent,
      totalAllSpent,
      activeRemaining,
      carried,
      totalCashHeld,
    };
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveSupervisor({
      id: `supv-${Date.now()}`,
      name: trimmed,
      roleTitle: newRole.trim() || undefined,
      mobile: newMobile.trim() || undefined,
      status: 'active',
      joinedDate: todayLocal(),
    });
    setNewName('');
    setNewRole('');
    setNewMobile('');
    setAdding(false);
    toast(L(`تمت إضافة المشرف "${trimmed}".`, `Added supervisor "${trimmed}".`));
  };

  const toggleLeave = (sup: SiteSupervisor) => {
    const nextStatus: SupervisorStatus = sup.status === 'on_leave' ? 'active' : 'on_leave';
    onSaveSupervisor({ ...sup, status: nextStatus });
    toast(
      nextStatus === 'on_leave'
        ? L(`تم تحويل "${sup.name}" إلى حالة إجازة — يمكنك تعيين مشرف بديل للعهد الجديدة.`, `Marked "${sup.name}" on leave.`)
        : L(`تمت إعادة تفعيل المشرف "${sup.name}".`, `Reactivated supervisor "${sup.name}".`)
    );
  };

  const openClearance = (sup: SiteSupervisor) => {
    const alternatives = activeSupervisors.filter((s) => s.name.trim() !== sup.name.trim());
    const m = supervisorMetrics(sup);
    setClearingSup(sup);
    // If upgrading a preliminary clearance OR zero balance, default to final_return; otherwise default to preliminary so we never accidentally issue a release while debt exists
    if (sup.status === 'preliminary_cleared' || m.totalCashHeld <= 0.01) {
      setClearanceType('final_return');
    } else {
      setClearanceType('preliminary');
    }
    setCashConfirmed(m.totalCashHeld <= 0.01);
    setTransferTarget(alternatives[0]?.name ?? '');
    setClearanceDate(todayLocal());
    setClearanceNotes('');
  };

  const handleConfirmClearance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearingSup) return;
    const m = supervisorMetrics(clearingSup);

    if (clearanceType === 'final_transfer' && !transferTarget.trim()) {
      toast(L('أضف مشرفاً بديلاً نشطاً أولاً لتحويل الرصيد إليه.', 'Add an active replacement supervisor first.'), {
        type: 'error',
      });
      return;
    }

    if (
      (clearanceType === 'final_return' || clearanceType === 'final_transfer') &&
      m.totalCashHeld > 0.01 &&
      !cashConfirmed
    ) {
      toast(
        L(
          'يرجى تأكيد استلام المبلغ المتبقي فعلياً قبل إصدار محضر إخلاء الطرف النهائي، أو اختر «محضر تصفية مبدئي».',
          'Confirm physical cash receipt/handover before issuing Final Clearance, or choose Preliminary Statement.'
        ),
        { type: 'error' }
      );
      return;
    }

    onClearSupervisor({
      supervisor: clearingSup,
      clearanceType,
      transferToSupervisorName:
        clearanceType === 'final_transfer' ? transferTarget.trim() : undefined,
      clearanceDate,
      notes: clearanceNotes.trim() || undefined,
    });
    setClearingSup(null);
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={L('إدارة مشرفي العهد والتصفية', 'Site Supervisors & Clearance')}
      size="lg"
    >
      <div className="p-6 space-y-5">
        {/* Clearance sub-view */}
        {clearingSup ? (
          (() => {
            const m = supervisorMetrics(clearingSup);
            const isUpgrading = clearingSup.status === 'preliminary_cleared';
            const alternatives = activeSupervisors.filter(
              (s) => s.name.trim() !== clearingSup.name.trim()
            );
            const hasBalance = m.totalCashHeld > 0.01;
            const isPreliminarySelected = hasBalance && clearanceType === 'preliminary';

            return (
              <form onSubmit={handleConfirmClearance} className="space-y-5">
                <div className="p-4 rounded-xl border bg-slate-50 border-slate-200">
                  <div className="text-sm font-bold text-slate-900">
                    {isUpgrading
                      ? L(
                          `تصفية نهائية وإخلاء طرف: ${clearingSup.name}`,
                          `Final Clearance: ${clearingSup.name}`
                        )
                      : L(`تصفية عهدة: ${clearingSup.name}`, `Custody Clearance: ${clearingSup.name}`)}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">{L('العهد المفتوحة', 'Open Custodies')}</div>
                    <div className="font-mono-num font-bold text-slate-900 mt-0.5">{m.activeCount}</div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">{L('المصروف بفواتير', 'Receipted Spend')}</div>
                    <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                      {formatCurrency(m.totalAllSpent, currency)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-slate-500">
                      {L('المتبقي بذمة المشرف', 'Balance Owed')}
                    </div>
                    <div
                      className={`font-mono-num font-bold mt-0.5 ${
                        hasBalance ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(m.totalCashHeld, currency)}
                    </div>
                  </div>
                </div>

                {hasBalance ? (
                  <div className="space-y-2.5">
                    <label className={LABEL_CLS}>
                      {L('نوع المحضر', 'Clearance Type')}
                    </label>

                    {!isUpgrading && (
                      <label
                        className={`flex items-start gap-2.5 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                          clearanceType === 'preliminary'
                            ? 'bg-slate-100/70 border-slate-400'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          checked={clearanceType === 'preliminary'}
                          onChange={() => {
                            setClearanceType('preliminary');
                            setCashConfirmed(false);
                          }}
                          className="mt-0.5"
                        />
                        <div className="text-xs font-semibold text-slate-900">
                          {L('محضر تصفية مبدئي (بدون إخلاء طرف)', 'Preliminary Statement (No release)')}
                        </div>
                      </label>
                    )}

                    <label
                      className={`flex items-start gap-2.5 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                        clearanceType === 'final_return'
                          ? 'bg-slate-100/70 border-teal-600'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        checked={clearanceType === 'final_return'}
                        onChange={() => {
                          setClearanceType('final_return');
                          setCashConfirmed(false);
                        }}
                        className="mt-0.5"
                      />
                      <div className="text-xs font-semibold text-slate-900">
                        {L('استلام المبلغ للخزينة — تصفية نهائية وإخلاء طرف', 'Returned to treasury — Final clearance')}
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2.5 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                        clearanceType === 'final_transfer'
                          ? 'bg-slate-100/70 border-teal-600'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        checked={clearanceType === 'final_transfer'}
                        onChange={() => {
                          setClearanceType('final_transfer');
                          setCashConfirmed(false);
                        }}
                        className="mt-0.5"
                      />
                      <div className="text-xs flex-1">
                        <div className="font-semibold text-slate-900">
                          {L('تسليم الرصيد لمشرف بديل — تصفية نهائية وإخلاء طرف', 'Transfer to replacement — Final clearance')}
                        </div>
                        {clearanceType === 'final_transfer' && (
                          <div className="mt-2.5">
                            {alternatives.length === 0 ? (
                              <div className="text-red-700 font-semibold">
                                {L('لا يوجد مشرف بديل نشط.', 'No active replacement supervisor.')}
                              </div>
                            ) : (
                              <select
                                value={transferTarget}
                                onChange={(e) => setTransferTarget(e.target.value)}
                                className={INPUT_CLS}
                              >
                                {alternatives.map((alt) => (
                                  <option key={alt.id} value={alt.name}>
                                    {alt.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                    </label>

                    {(clearanceType === 'final_return' || clearanceType === 'final_transfer') && (
                      <label className="flex items-start gap-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cashConfirmed}
                          onChange={(e) => setCashConfirmed(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span className="text-xs font-semibold text-slate-900 leading-relaxed">
                          {clearanceType === 'final_transfer'
                            ? L(
                                `أؤكد استلام المشرف البديل (${transferTarget || '—'}) للمبلغ المتبقي (${formatCurrency(m.totalCashHeld, currency)}) فعلياً وتصفير ذمة ${clearingSup.name} بالكامل.`,
                                `I confirm replacement (${transferTarget || '—'}) physically received ${formatCurrency(m.totalCashHeld, currency)} and ${clearingSup.name}'s balance is now zero.`
                              )
                            : L(
                                `أؤكد استلام المبلغ المتبقي (${formatCurrency(m.totalCashHeld, currency)}) فعلياً في الخزينة قبل المحضر وتصفير ذمة ${clearingSup.name} بالكامل.`,
                                `I confirm ${formatCurrency(m.totalCashHeld, currency)} was physically returned to treasury and ${clearingSup.name}'s balance is now zero.`
                              )}
                        </span>
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                    <span>
                      {L(
                        'الرصيد المتبقي بذمة المشرف يساوي 0.00 — يمكن إصدار محضر التصفية النهائي وإخلاء الطرف مباشرةً.',
                        'Supervisor balance is 0.00 — ready to issue Final Clearance & Release immediately.'
                      )}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={LABEL_CLS}>{L('تاريخ المحضر', 'Certificate Date')}</label>
                    <input
                      type="date"
                      value={clearanceDate}
                      onChange={(e) => setClearanceDate(e.target.value)}
                      className={`${INPUT_CLS} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>{L('ملاحظات المحضر', 'Certificate Notes')}</label>
                    <input
                      type="text"
                      value={clearanceNotes}
                      onChange={(e) => setClearanceNotes(e.target.value)}
                      placeholder={
                        isPreliminarySelected
                          ? L('مثال: يتعهد بسداد المتبقي خلال 3 أيام', 'e.g. Balance to be returned within 3 days')
                          : L('مثال: استلام كامل الفواتير والمتبقي نقداً', 'e.g. All receipts verified, cash returned')
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setClearingSup(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="submit"
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg ${
                      isPreliminarySelected
                        ? 'bg-amber-700 hover:bg-amber-800'
                        : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    {isPreliminarySelected ? (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{L('إصدار محضر تصفية مبدئي (إثبات ذمة)', 'Issue Preliminary Statement')}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{L('إصدار محضر تصفية نهائي وإخلاء طرف', 'Issue Final Clearance & Release')}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            );
          })()
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Users className="w-4 h-4 text-teal-800" />
                <span>
                  {L('المشرفون المسجلون بالمشروع', 'Project Supervisors')} ({supervisors.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAdding((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{L('إضافة مشرف جديد', 'Add Supervisor')}</span>
              </button>
            </div>

            {adding && (
              <form
                onSubmit={handleAdd}
                className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
              >
                <div className="text-xs font-bold text-slate-900">
                  {L('بيانات المشرف الجديد', 'New Supervisor Details')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={LABEL_CLS}>{L('الاسم *', 'Name *')}</label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={L('مثال: م. خالد العتيبي', 'e.g. Eng. Khalid')}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>{L('المسمى (اختياري)', 'Role (optional)')}</label>
                    <input
                      type="text"
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value)}
                      placeholder={L('مشرف موقع / بديل', 'Site Supervisor / Backup')}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>{L('الجوال (اختياري)', 'Mobile (optional)')}</label>
                    <input
                      type="text"
                      value={newMobile}
                      onChange={(e) => setNewMobile(e.target.value)}
                      className={`${INPUT_CLS} font-mono-num`}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    {L('حفظ المشرف', 'Save Supervisor')}
                  </button>
                </div>
              </form>
            )}

            {supervisors.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
                {L('لم يتم تعيين أي مشرف بعد. اضغط «إضافة مشرف جديد» للبدء.', 'No supervisors added yet. Click "Add Supervisor" to begin.')}
              </div>
            ) : (
              <div className="space-y-3">
                {supervisors.map((sup) => {
                  const m = supervisorMetrics(sup);
                  const statusTone =
                    sup.status === 'active'
                      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      : sup.status === 'on_leave'
                      ? 'text-amber-800 bg-amber-50 border-amber-200'
                      : sup.status === 'preliminary_cleared'
                      ? 'text-red-800 bg-red-50 border-red-200'
                      : 'text-slate-600 bg-slate-100 border-slate-200';
                  return (
                    <div
                      key={sup.id}
                      className="p-4 bg-white border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{sup.name}</span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold border rounded-md ${statusTone}`}
                          >
                            {localizeSupervisorStatus(sup.status, lang)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num">
                          {sup.roleTitle && <span>{sup.roleTitle}</span>}
                          {sup.mobile && <span>{sup.mobile}</span>}
                          <span>
                            {L('عهد مفتوحة', 'Open')}: {m.activeCount}
                          </span>
                          <span>
                            {sup.status === 'preliminary_cleared'
                              ? L('ذمة مستحقة عليه', 'Debt Owed')
                              : L('رصيد بذمته', 'Cash Held')}
                            :{' '}
                            <strong
                              className={
                                m.totalCashHeld > 0.01
                                  ? sup.status === 'preliminary_cleared'
                                    ? 'text-red-700'
                                    : 'text-teal-800'
                                  : 'text-emerald-700'
                              }
                            >
                              {formatCurrency(m.totalCashHeld, currency)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {sup.status === 'preliminary_cleared' ? (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openClearance(sup)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{L('إصدار تصفية نهائية وإخلاء طرف', 'Issue Final Clearance')}</span>
                          </button>
                        </div>
                      ) : sup.status !== 'cleared' ? (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleLeave(sup)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg"
                          >
                            {sup.status === 'on_leave' ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>{L('عودة من الإجازة', 'Return Active')}</span>
                              </>
                            ) : (
                              <>
                                <Palmtree className="w-3.5 h-3.5" />
                                <span>{L('إجازة', 'On Leave')}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openClearance(sup)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            <span>{L('تصفية مشرف', 'Clearance')}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-700 font-mono-num font-semibold flex items-center gap-1.5">
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>
                            {L('تم إخلاء الطرف', 'Final Clearance')} {sup.finalClearanceDate || sup.clearanceDate || ''}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </SlideDrawer>
  );
}
