import { ArrowLeft, ArrowRight, CheckCircle2, Compass, Sparkles } from 'lucide-react';
import React from 'react';
import { ActiveTab, Language, ProjectState } from '../../types';
import { getProjectPartnerNames } from '../../utils/partners';

export interface WorkflowAnalysis {
  hasBoq: boolean;
  supplyItemsCount: number;
  supplyItemsWithoutMaterials: string[]; // BOQ IDs
  hasMaterials: boolean;
  hasSuppliers: boolean;
  hasSubcontractors: boolean;
  hasActiveSupervisor: boolean;
  boqWithoutContractorCount: number;
  boqWithoutSupplierCount: number;
  hasDeliveries: boolean;
  hasEquipmentRentals: boolean;
  hasMeasurements: boolean;
  isLaborOnlyProject: boolean;
  nextMissingStep: {
    id: 'boq' | 'materials' | 'partners' | 'supply' | 'progress' | 'complete';
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
    ctaAr: string;
    ctaEn: string;
    targetTab: ActiveTab;
  };
}

export function analyzeProjectWorkflow(state: ProjectState): WorkflowAnalysis {
  const isLaborOnlyProject = state.projectInfo.projectMode === 'Labor Only';
  const hasBoq = state.boqItems.length > 0;
  const supplyItems = isLaborOnlyProject
    ? []
    : state.boqItems.filter((b) => b.scopeType !== 'Labor Only');
  const supplyItemsWithoutMaterials = supplyItems
    .filter((b) => !state.materialRecipes.some((m) => m.boqItemId === b.id))
    .map((b) => b.id);
  const hasMaterials = state.materialRecipes.length > 0;

  // CRITICAL: Evaluate ONLY partners assigned/linked to THIS project (not global directory)
  const projectSuppliers = getProjectPartnerNames(state, 'supplier');
  const projectSubcontractors = getProjectPartnerNames(state, 'subcontractor');
  const hasSuppliers = projectSuppliers.length > 0;
  const hasSubcontractors = projectSubcontractors.length > 0;

  const activeSupervisors = (state.supervisors ?? []).filter((s) => s.status === 'active');
  const hasActiveSupervisor =
    activeSupervisors.length > 0 ||
    Boolean(
      state.projectInfo.siteSupervisor.trim() &&
        !(state.supervisors ?? []).some(
          (s) =>
            s.name.trim() === state.projectInfo.siteSupervisor.trim() &&
            s.status !== 'active'
        )
    );

  const boqWithoutContractorCount = state.boqItems.filter(
    (b) => !b.laborSubcontractorName.trim() && !(b.laborSplits && b.laborSplits.length > 0)
  ).length;
  const boqWithoutSupplierCount = supplyItems.filter((b) => !b.primarySupplierName.trim()).length;

  const hasDeliveries = state.supplyDeliveries.length > 0;
  const hasEquipmentRentals = (state.equipmentRentals ?? []).length > 0;
  const hasMeasurements = state.progressMeasurements.length > 0;

  let nextMissingStep: WorkflowAnalysis['nextMissingStep'];
  if (!hasBoq) {
    nextMissingStep = {
      id: 'boq',
      titleAr: 'أضف بنود جدول الكميات المتفق عليها مع المالك',
      titleEn: 'Add agreed contract BOQ items',
      descAr: 'الخطوة الأولى بعد إنشاء المشروع هي إدخال بنود العقد وكمياتها وأسعارها لتنطلق منها المواد والمعدات والإنجاز والمستخلصات.',
      descEn: 'Start by entering the agreed contract items, quantities, and unit rates to unlock materials, equipment, progress, and claims.',
      ctaAr: 'إضافة بنود الجدول',
      ctaEn: 'Add BOQ Items',
      targetTab: 'boq',
    };
  } else if (supplyItems.length > 0 && supplyItemsWithoutMaterials.length > 0) {
    nextMissingStep = {
      id: 'materials',
      titleAr: 'أضف مكونات المواد للبنود',
      titleEn: 'Add material recipes to supply items',
      descAr: `يوجد ${supplyItemsWithoutMaterials.length} بند توريد وتركيب بدون مواد مسجلة؛ إضافتها تفعّل التوريدات ومراقبة الفاقد.`,
      descEn: `${supplyItemsWithoutMaterials.length} supply item(s) still need materials before deliveries can be recorded.`,
      ctaAr: 'إضافة المواد',
      ctaEn: 'Add Materials',
      targetTab: 'boq',
    };
  } else if (!hasSubcontractors || (supplyItems.length > 0 && !hasSuppliers)) {
    nextMissingStep = {
      id: 'partners',
      titleAr: 'أسند المقاولين والموردين للبنود',
      titleEn: 'Assign subcontractors and suppliers',
      descAr: 'إسناد المقاول والمورد لهذا المشروع يربط الإنجاز والمواد بكشوف الحسابات تلقائياً.',
      descEn: 'Assigning contractors and suppliers links progress and deliveries straight to account statements.',
      ctaAr: 'إسناد الشركاء',
      ctaEn: 'Assign Partners',
      targetTab: 'boq',
    };
  } else if (supplyItems.length > 0 && hasMaterials && !hasDeliveries) {
    nextMissingStep = {
      id: 'supply',
      titleAr: 'سجّل أول توريد مواد للموقع',
      titleEn: 'Record your first material delivery',
      descAr: 'جدول الكميات والمواد جاهز؛ يمكنك الآن تسجيل التوريدات أو تأجير المعدات ومتابعة الفواتير.',
      descEn: 'Your BOQ and materials are ready. Log your first site delivery or equipment rental.',
      ctaAr: 'المواد والمعدات',
      ctaEn: 'Materials & Equipment',
      targetTab: 'supply',
    };
  } else if (!hasMeasurements) {
    nextMissingStep = {
      id: 'progress',
      titleAr: 'سجّل أول قياس إنجاز للمشروع',
      titleEn: 'Log your first progress measurement',
      descAr: 'تسجيل الإنجاز يحسب مستحقات المقاولين ويجهّز خطاب المستخلص للمالك بضغطة زر.',
      descEn: 'Logging executed work calculates contractor payables and prepares Client Payment Certificates.',
      ctaAr: 'تسجيل إنجاز',
      ctaEn: 'Log Progress',
      targetTab: 'progress',
    };
  } else {
    nextMissingStep = {
      id: 'complete',
      titleAr: 'مسار المشروع مكتمل وجاهز للتقارير والمستخلصات',
      titleEn: 'Project workflow is active and ready',
      descAr: '',
      descEn: '',
      ctaAr: 'إصدار تقرير',
      ctaEn: 'Create Report',
      targetTab: 'reports',
    };
  }

  return {
    hasBoq,
    supplyItemsCount: supplyItems.length,
    supplyItemsWithoutMaterials,
    hasMaterials,
    hasSuppliers,
    hasSubcontractors,
    hasActiveSupervisor,
    boqWithoutContractorCount,
    boqWithoutSupplierCount,
    hasDeliveries,
    hasEquipmentRentals,
    hasMeasurements,
    isLaborOnlyProject,
    nextMissingStep,
  };
}

/**
 * Calm horizontal setup stepper shown on Overview when foundational steps are incomplete.
 */
export function ProjectJourneyStepper({
  state,
  lang,
  onNavigate,
}: {
  state: ProjectState;
  lang: Language;
  onNavigate: (tab: ActiveTab) => void;
}) {
  const wf = analyzeProjectWorkflow(state);
  if (wf.nextMissingStep.id === 'complete') return null;

  const isAr = lang === 'ar';
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  const steps: Array<{
    id: string;
    label: string;
    done: boolean;
    tab: ActiveTab;
  }> = [
    { id: 'proj', label: isAr ? '1. المشروع' : '1. Project', done: true, tab: 'boq' },
    { id: 'boq', label: isAr ? '2. جدول الكميات' : '2. BOQ', done: wf.hasBoq, tab: 'boq' },
    ...(!wf.isLaborOnlyProject
      ? [
          {
            id: 'mat',
            label: isAr ? '3. المواد والشركاء' : '3. Materials & Partners',
            done:
              wf.hasBoq &&
              wf.supplyItemsWithoutMaterials.length === 0 &&
              wf.hasSuppliers &&
              wf.hasSubcontractors,
            tab: 'boq' as ActiveTab,
          },
          {
            id: 'sup',
            label: isAr ? '4. المواد والمعدات' : '4. Materials & Equip.',
            done: wf.hasDeliveries || wf.hasEquipmentRentals,
            tab: 'supply' as ActiveTab,
          },
          {
            id: 'prog',
            label: isAr ? '5. الإنجاز والمستخلص' : '5. Progress & Claim',
            done: wf.hasMeasurements,
            tab: 'progress' as ActiveTab,
          },
        ]
      : [
          {
            id: 'part',
            label: isAr ? '3. المقاولون' : '3. Subcontractors',
            done: wf.hasSubcontractors,
            tab: 'boq' as ActiveTab,
          },
          {
            id: 'prog',
            label: isAr ? '4. الإنجاز والمستخلص' : '4. Progress & Claim',
            done: wf.hasMeasurements,
            tab: 'progress' as ActiveTab,
          },
        ]),
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0 mt-0.5">
            <Compass className="w-4 h-4 text-teal-800" />
          </div>
          <div>
            <div className="text-xs font-semibold text-teal-800">
              {isAr ? 'الخطوة التالية المقترحة' : 'Suggested Next Step'}
            </div>
            <h2 className="text-sm font-bold text-slate-900 mt-0.5">
              {isAr ? wf.nextMissingStep.titleAr : wf.nextMissingStep.titleEn}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
              {isAr ? wf.nextMissingStep.descAr : wf.nextMissingStep.descEn}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate(wf.nextMissingStep.targetTab)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
        >
          <span>{isAr ? wf.nextMissingStep.ctaAr : wf.nextMissingStep.ctaEn}</span>
          <Arrow className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="pt-3 border-t border-slate-200/80 grid grid-cols-2 sm:grid-cols-5 gap-2">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onNavigate(s.tab)}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors text-start ${
              s.done
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-teal-300 hover:text-teal-900'
            }`}
          >
            <CheckCircle2
              className={`w-3.5 h-3.5 shrink-0 ${s.done ? 'text-emerald-700' : 'text-slate-400'}`}
            />
            <span className="truncate">{s.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Calm, polite contextual guidance banner shown inside any module when a prerequisite step is missing.
 */
export function GentleStepNotice({
  lang,
  title,
  description,
  tone = 'teal',
  primaryAction,
  secondaryAction,
}: {
  lang: Language;
  title: string;
  description: string;
  tone?: 'teal' | 'amber';
  primaryAction?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
}) {
  const Arrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  const styles =
    tone === 'amber'
      ? {
          wrap: 'bg-amber-50/70 border-amber-200',
          iconWrap: 'bg-white border-amber-200 text-amber-800',
          title: 'text-amber-900',
          desc: 'text-amber-800/90',
          btn: 'bg-slate-900 hover:bg-slate-800 text-white',
        }
      : {
          wrap: 'bg-teal-50/60 border-teal-200',
          iconWrap: 'bg-white border-teal-200 text-teal-800',
          title: 'text-slate-900',
          desc: 'text-slate-600',
          btn: 'bg-teal-700 hover:bg-teal-800 text-white',
        };

  return (
    <div
      className={`no-print rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${styles.wrap}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${styles.iconWrap}`}
        >
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className={`text-sm font-bold ${styles.title}`}>{title}</div>
          <p className={`text-xs mt-1 leading-relaxed max-w-2xl ${styles.desc}`}>{description}</p>
        </div>
      </div>
      {(primaryAction || secondaryAction) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              {secondaryAction.label}
            </button>
          )}
          {primaryAction && (
            <button
              type="button"
              onClick={primaryAction.onClick}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${styles.btn}`}
            >
              <span>{primaryAction.label}</span>
              <Arrow className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
