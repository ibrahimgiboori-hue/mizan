import { Lock, LockOpen, Percent, ScrollText, Settings2 } from 'lucide-react';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Language, ProjectInfo, ProjectState } from '../types';
import { computeBudgetControlSummary, formatCurrency } from '../utils/calculations';
import { ContractTermsDrawer } from './ContractTermsDrawer';
import { ProjectInfoDrawer } from './ProjectInfoDrawer';
import { useFeedback } from './ui/Feedback';
import { useWorkflowGate } from './ui/WorkflowGate';

/**
 * Project-level tools (details, budget, contract terms, close/reopen) live in
 * the sidebar under the project selector, so they are in the same place on
 * every screen instead of moving between page headers.
 */
export function ProjectTools({
  state,
  lang,
  onOpenBudget,
  onUpdateProjectInfo,
  onAfterAction,
}: {
  state: ProjectState;
  lang: Language;
  onOpenBudget: () => void;
  onUpdateProjectInfo: (info: ProjectInfo) => void;
  onAfterAction?: () => void;
}) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const { confirm } = useFeedback();
  const gate = useWorkflowGate();
  const [infoOpen, setInfoOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const currency = state.projectInfo.currency || 'SAR';
  const isClosed = state.projectInfo.projectStatus === 'completed';

  const run = (fn: () => void) => () => {
    onAfterAction?.();
    fn();
  };

  const confirmClose = async () => {
    const budget = computeBudgetControlSummary(state);
    const ok = await confirm({
      title: L('إغلاق المشروع وتحرير الفائض؟', 'Close Project & Release Savings?'),
      message: L(
        `عند إغلاق المشروع سيُحرّر الفائض غير المصروف من مخصصات التكاليف (${formatCurrency(budget.reservedUnspentCostExclVat, currency)}) ويُضاف إلى صافي الهامش النهائي.`,
        `Closing the project releases unspent cost reserves (${formatCurrency(budget.reservedUnspentCostExclVat, currency)}) into final realized profit.`
      ),
    });
    if (ok) onUpdateProjectInfo({ ...state.projectInfo, projectStatus: 'completed' });
  };

  const toggleStatus = async () => {
    if (isClosed) {
      const ok = await confirm({
        title: L('إعادة فتح المشروع؟', 'Reopen Project?'),
        message: L(
          'سيعود المشروع لحالة قيد التنفيذ وتُحجز مخصصات التكاليف المتبقية من جديد.',
          'The project will return to active status and unspent cost budgets will be reserved again.'
        ),
      });
      if (ok) onUpdateProjectInfo({ ...state.projectInfo, projectStatus: 'active' });
      return;
    }
    gate('close_project', () => void confirmClose());
  };

  const items: Array<{ key: string; icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void }> = [
    { key: 'info', icon: Settings2, label: L('بيانات المشروع', 'Project details'), onClick: run(() => setInfoOpen(true)) },
    { key: 'budget', icon: Percent, label: L('ميزانية المشروع', 'Project budget'), onClick: run(() => gate('set_budget', onOpenBudget)) },
    { key: 'terms', icon: ScrollText, label: L('شروط العقد', 'Contract terms'), onClick: run(() => setTermsOpen(true)) },
    {
      key: 'status',
      icon: isClosed ? LockOpen : Lock,
      label: isClosed ? L('إعادة فتح المشروع', 'Reopen project') : L('إغلاق المشروع', 'Close project'),
      onClick: run(() => void toggleStatus()),
    },
  ];

  return (
    <>
      <div className="space-y-0.5">
        {items.map(({ key, icon: Icon, label, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className="w-full flex items-center gap-3 px-3.5 py-1.5 text-[12.5px] font-medium text-slate-400 hover:text-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <ProjectInfoDrawer
              open={infoOpen}
              state={state}
              lang={lang}
              onClose={() => setInfoOpen(false)}
              onSave={onUpdateProjectInfo}
            />
            <ContractTermsDrawer
              open={termsOpen}
              state={state}
              lang={lang}
              onClose={() => setTermsOpen(false)}
              onSave={onUpdateProjectInfo}
            />
          </>,
          document.body
        )}
    </>
  );
}
