import { ArrowLeft, ArrowRight } from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { t } from '../../i18n';
import { AlertActionTarget, Language, ProjectState } from '../../types';
import {
  checkDeletion,
  checkStep,
  checkWorkflow,
  DeletableKind,
  nextSetupStep,
  WorkflowAction,
  WorkflowGateResult,
  WorkflowStepStatus,
} from '../../utils/workflowRules';

type GateFn = (action: WorkflowAction, proceed: () => void, opts?: { partnerName?: string }) => void;
/** Returns true (and tells the user what to remove first) when the record cannot be deleted yet. */
type DeleteGuardFn = (kind: DeletableKind, id: string) => boolean;
type GoToStepFn = (step: WorkflowStepStatus) => void;

const GateContext = createContext<GateFn>((_a, proceed) => proceed());
const DeleteGuardContext = createContext<DeleteGuardFn>(() => false);
const GoToStepContext = createContext<GoToStepFn>(() => undefined);

/** Run `proceed` only when what this action needs exists; otherwise point to the nearest missing step. */
export function useWorkflowGate(): GateFn {
  return useContext(GateContext);
}

/** Call before the "delete?" confirmation. */
export function useDeleteGuard(): DeleteGuardFn {
  return useContext(DeleteGuardContext);
}

export function WorkflowGateProvider({
  state,
  lang,
  onGoTo,
  children,
}: {
  state: ProjectState;
  lang: Language;
  onGoTo: (target: AlertActionTarget) => void;
  children: React.ReactNode;
}) {
  const [pending, setPending] = useState<{ result: WorkflowGateResult; proceed?: () => void } | null>(null);
  // After approving the budget from a gate, the original action continues by itself
  const [resume, setResume] = useState<{ action: WorkflowAction; proceed: () => void; opts?: { partnerName?: string } } | null>(null);
  const [lastAction, setLastAction] = useState<{ action: WorkflowAction; opts?: { partnerName?: string } } | null>(null);

  const gate = useCallback<GateFn>(
    (action, proceed, opts) => {
      const result = checkWorkflow(state, action, opts);
      if (!result.missing) proceed();
      else {
        setLastAction({ action, opts });
        setPending({ result, proceed });
      }
    },
    [state]
  );

  const guardDelete = useCallback<DeleteGuardFn>(
    (kind, id) => {
      const result = checkDeletion(state, kind, id);
      if (!result.missing) return false;
      setPending({ result });
      return true;
    },
    [state]
  );

  // Going to a step first checks what that step itself needs — one step back at a time.
  const goToStep = useCallback<GoToStepFn>(
    (step) => {
      if (step.id !== 'check') {
        const before = checkStep(state, step.id);
        if (before.missing) {
          setPending({ result: before });
          return;
        }
      }
      setPending(null);
      if (step.fix) onGoTo(step.fix);
    },
    [state, onGoTo]
  );

  useEffect(() => {
    if (!resume) return;
    if (checkWorkflow(state, resume.action, resume.opts).missing) return;
    const next = resume.proceed;
    setResume(null);
    next();
  }, [state, resume]);

  const missing = pending?.result.missing;
  return (
    <GateContext.Provider value={gate}>
      <DeleteGuardContext.Provider value={guardDelete}>
        <GoToStepContext.Provider value={goToStep}>
          {children}
          {pending && missing && (
            <GateDialog
              lang={lang}
              step={missing}
              continueLabel={lang === 'ar' ? pending.result.continueLabelAr : pending.result.continueLabelEn}
              onClose={() => setPending(null)}
              onFix={() => {
                // The budget opens over the current screen, so the action can resume once it is approved
                if (missing.id === 'budget' && pending.proceed && lastAction) {
                  setResume({ action: lastAction.action, proceed: pending.proceed, opts: lastAction.opts });
                }
                goToStep(missing);
              }}
              onContinue={() => {
                const p = pending.proceed;
                setPending(null);
                p?.();
              }}
            />
          )}
        </GoToStepContext.Provider>
      </DeleteGuardContext.Provider>
    </GateContext.Provider>
  );
}

function GateDialog({
  lang,
  step,
  continueLabel,
  onClose,
  onFix,
  onContinue,
}: {
  lang: Language;
  step: WorkflowStepStatus;
  continueLabel?: string;
  onClose: () => void;
  onFix: () => void;
  onContinue: () => void;
}) {
  const ar = lang === 'ar';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const text = ar ? step.missingAr : step.missingEn;
  return (
    <div
      className="no-print fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="alertdialog" aria-modal="true" aria-label={text} className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <p className="p-5 text-sm font-semibold text-slate-900 leading-relaxed">{text}</p>
        <div className="px-5 py-3.5 bg-slate-100/70 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
          >
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          {continueLabel && (
            <button
              type="button"
              onClick={onContinue}
              className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
            >
              {continueLabel}
            </button>
          )}
          {step.fix && (
            <button
              type="button"
              autoFocus
              onClick={onFix}
              className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {ar ? step.fix.actionLabelAr : step.fix.actionLabelEn}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Overview line pointing to the next setup step; hidden once setup is complete. */
const TAB_NAV_KEY: Record<string, string> = {
  overview: 'navOverview',
  boq: 'navBoq',
  supply: 'navSupply',
  progress: 'navProgress',
  pettyCash: 'navPettyCash',
  accounts: 'navAccounts',
  reports: 'navReports',
  audit: 'navAudit',
};

/**
 * The next setup step, shown on the dashboard. The dashboard only points to
 * the screen where the step is done; it never starts an entry itself.
 */
export function NextStepBar({ state, lang }: { state: ProjectState; lang: Language }) {
  const goToStep = useContext(GoToStepContext);
  const next = nextSetupStep(state);
  if (!next) return null;
  const ar = lang === 'ar';
  const fix = next.fix;
  const opensBudget = fix?.intent === 'open_budget';
  const label = !fix
    ? ''
    : opensBudget
    ? ar
      ? fix.actionLabelAr
      : fix.actionLabelEn
    : `${ar ? 'الانتقال إلى' : 'Go to'} ${t(lang, TAB_NAV_KEY[fix.tab] as Parameters<typeof t>[1])}`;
  const Arrow = ar ? ArrowLeft : ArrowRight;
  return (
    <div className="no-print bg-white border border-teal-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm font-semibold text-slate-800">{ar ? next.missingAr : next.missingEn}</span>
      {fix && (
        <button
          type="button"
          onClick={() => goToStep(opensBudget ? next : { ...next, fix: { ...fix, intent: 'open_tab' } })}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
        >
          <span>{label}</span>
          <Arrow className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
