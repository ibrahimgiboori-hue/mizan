import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  CloudOff,
  Download,
  FileSpreadsheet,
  Globe,
  HardHat,
  Landmark,
  LayoutDashboard,
  Loader2,
  Menu,
  PackageCheck,
  Plus,
  Settings,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountsModule } from './components/AccountsModule';
import { AuditLogModule } from './components/AuditLogModule';
import { BoqModule } from './components/BoqModule';
import { OverviewModule } from './components/OverviewModule';
import { PettyCashModule } from './components/PettyCashModule';
import { ProgressModule } from './components/ProgressModule';
import { ReportsModule } from './components/ReportsModule';
import { SupplyModule } from './components/SupplyModule';
import { SlideDrawer } from './components/ui/ArchitecturalKit';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { FeedbackProvider, useFeedback } from './components/ui/Feedback';
import { t } from './i18n';
import { SAMPLE_PROJECT_STATE } from './sampleData';
import {
  ActiveTab,
  AlertActionTarget,
  AuditCategory,
  AuditLogEntry,
  BoqItem,
  LaborSplit,
  Language,
  MaterialRecipeItem,
  PartnerProfile,
  PaymentInstallment,
  PettyCashCustody,
  PettyCashExpense,
  ProgressMeasurement,
  ProjectInfo,
  ProjectMode,
  ProjectSnapshot,
  ProjectState,
  SubcontractorPayment,
  SupplyDelivery,
  WorkspaceData,
  WorkspaceProject,
} from './types';
import {
  computeAllBoqMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  expenseInclVat,
  formatCurrency,
  getEffectiveLaborUnitRate,
  getMeasurementPayable,
  round2,
} from './utils/calculations';
import { formatTimeOnly, nowLocalLabel, todayLocal, toLocalDateString } from './utils/date';
import { loadExcel } from './utils/excelLazy';
import { upsertPartnerList } from './utils/partners';
import {
  buildBackupBlob,
  downloadBlob,
  loadWorkspace,
  mergePartnerDirectories,
  normalizeWorkspace,
  requestPersistentStorage,
  saveWorkspace,
} from './utils/storage';

const STORAGE_LANG_KEY = 'ark_construction_lang_v1';
const MAX_AUTO_SNAPSHOTS = 10;
const BACKUP_REMINDER_DAYS = 7;

const VALID_TABS: ActiveTab[] = [
  'overview',
  'boq',
  'supply',
  'progress',
  'pettyCash',
  'accounts',
  'reports',
  'audit',
];

export type SubView = 'home' | 'details';

function parseHash(): { tab: ActiveTab; sub: SubView } {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/');
  const tab = (VALID_TABS as string[]).includes(parts[0]) ? (parts[0] as ActiveTab) : 'overview';
  const sub: SubView = parts[1] === 'details' ? 'details' : 'home';
  return { tab, sub };
}

function createDefaultLog(state: ProjectState): AuditLogEntry[] {
  return [
    {
      id: `log-init-${Date.now()}`,
      timestamp: new Date().toISOString(),
      category: 'project',
      entityRef: state.projectInfo.quotationRef,
      summaryAr: `تم تهيئة مساحة عمل "${state.projectInfo.projectNameAr}".`,
      summaryEn: `Initialized workspace for "${state.projectInfo.projectNameEn}".`,
    },
  ];
}

function createInitialWorkspace(): WorkspaceData {
  const project: WorkspaceProject = {
    id: 'proj-1',
    state: SAMPLE_PROJECT_STATE,
    snapshots: [],
    auditLogs: createDefaultLog(SAMPLE_PROJECT_STATE),
    updatedAt: new Date().toISOString(),
  };
  return normalizeWorkspace({ version: 2, projects: [project], activeId: project.id, partners: [] });
}

function buildSnapshotSummary(state: ProjectState) {
  const metrics = computeAllBoqMetrics(state);
  const petty = computePettyCashSummary(state);
  const totalSellInclVat = round2(metrics.reduce((s, m) => s + m.totalSellInclVat, 0));
  const totalDirectCostInclVat = round2(metrics.reduce((s, m) => s + m.totalDirectCostInclVat, 0));
  return {
    quotationRef: state.projectInfo.quotationRef,
    totalSellInclVat,
    totalDirectCostInclVat,
    // Profit is reported before VAT — VAT is collected for ZATCA, it is not profit.
    expectedProfitInclVat: round2(metrics.reduce((s, m) => s + m.expectedProfitExclVat, 0)),
    boqCount: state.boqItems.length,
    supplyCount: state.supplyDeliveries.length,
    activeCustodyRemaining: petty.activeCustodyRemaining,
  };
}

function makeSnapshot(state: ProjectState, name: string, note: string): ProjectSnapshot {
  return {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    note,
    createdAt: new Date().toISOString(),
    projectState: JSON.parse(JSON.stringify(state)),
    summary: buildSnapshotSummary(state),
  };
}

/** Keeps manual snapshots, caps the automatic ones to the latest N. */
function pushSnapshot(list: ProjectSnapshot[], snap: ProjectSnapshot): ProjectSnapshot[] {
  const next = [snap, ...list];
  let autoCount = 0;
  return next.filter((s) => {
    if (!s.id.startsWith('snap-auto')) return true;
    autoCount += 1;
    return autoCount <= MAX_AUTO_SNAPSHOTS;
  });
}

type SaveStatus = { kind: 'idle' | 'saving' | 'saved' | 'error'; at?: string; detail?: string };

// ---------------------------------------------------------------------------

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      return localStorage.getItem(STORAGE_LANG_KEY) === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(STORAGE_LANG_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  return (
    <ErrorBoundary>
      <FeedbackProvider lang={lang}>
        <Workspace lang={lang} setLang={setLang} />
      </FeedbackProvider>
    </ErrorBoundary>
  );
}

function Workspace({
  lang,
  setLang,
}: {
  lang: Language;
  setLang: React.Dispatch<React.SetStateAction<Language>>;
}) {
  const [ws, setWs] = useState<WorkspaceData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadWorkspace()
      .then((res) => {
        if (cancelled) return;
        setWs(res.workspace ?? createInitialWorkspace());
      })
      .catch((e) => {
        if (!cancelled) setLoadError(String(e));
      });
    requestPersistentStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-sm text-red-800">
        {loadError}
      </div>
    );
  }
  if (!ws) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{lang === 'ar' ? 'جارٍ تحميل البيانات…' : 'Loading data…'}</span>
      </div>
    );
  }
  return <MainApp lang={lang} setLang={setLang} ws={ws} setWs={setWs as SetWs} />;
}

type SetWs = (updater: (prev: WorkspaceData) => WorkspaceData) => void;

function MainApp({
  lang,
  setLang,
  ws,
  setWs,
}: {
  lang: Language;
  setLang: React.Dispatch<React.SetStateAction<Language>>;
  ws: WorkspaceData;
  setWs: SetWs;
}) {
  const { toast, confirm } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  // ---------------- Persistence (debounced, with status + unload guard) ----------------
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'idle' });
  const firstRender = useRef(true);
  const pendingRef = useRef(false);
  const latestWs = useRef(ws);
  latestWs.current = ws;

  const flushSave = useCallback(async () => {
    pendingRef.current = false;
    setSaveStatus((s) => ({ ...s, kind: 'saving' }));
    const res = await saveWorkspace(latestWs.current);
    setSaveStatus(
      res.ok
        ? { kind: 'saved', at: new Date().toISOString() }
        : { kind: 'error', detail: res.error }
    );
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      // Persist immediately once so legacy data is migrated to the new store
      flushSave();
      return;
    }
    pendingRef.current = true;
    setSaveStatus((s) => ({ ...s, kind: 'saving' }));
    const h = window.setTimeout(flushSave, 350);
    return () => window.clearTimeout(h);
  }, [ws, flushSave]);

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (pendingRef.current) {
        flushSave();
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden' && pendingRef.current) flushSave();
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushSave]);

  // ---------------- Routing (tab in URL so refresh & back button work) ----------------
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const navigate = useCallback((tab: ActiveTab, sub: SubView = 'home') => {
    const hash = `#/${tab}${sub === 'details' ? '/details' : ''}`;
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute({ tab, sub });
  }, []);
  const activeTab = route.tab;

  // ---------------- Derived project state ----------------
  const activeProject = ws.projects.find((p) => p.id === ws.activeId) ?? ws.projects[0];
  const projectState: ProjectState = useMemo(
    () => ({ ...activeProject.state, partners: ws.partners }),
    [activeProject.state, ws.partners]
  );
  const snapshots = activeProject.snapshots;
  const auditLogs = activeProject.auditLogs;
  const currency = projectState.projectInfo.currency || 'SAR';
  const vatRate = projectState.projectInfo.vatRate ?? 0.15;

  const updateActive = useCallback(
    (fn: (proj: WorkspaceProject, partners: PartnerProfile[]) => {
      proj: WorkspaceProject;
      partners?: PartnerProfile[];
    }) => {
      setWs((prev) => {
        const target = prev.projects.find((p) => p.id === prev.activeId) ?? prev.projects[0];
        const res = fn(target, prev.partners);
        return {
          ...prev,
          partners: res.partners ?? prev.partners,
          projects: prev.projects.map((p) => (p.id === target.id ? res.proj : p)),
        };
      });
    },
    [setWs]
  );

  const setProjectState = useCallback(
    (updater: React.SetStateAction<ProjectState>) => {
      updateActive((proj, partners) => {
        const view: ProjectState = { ...proj.state, partners };
        const next = typeof updater === 'function' ? updater(view) : updater;
        const { partners: nextPartners, ...rest } = next;
        return {
          proj: { ...proj, state: { ...rest }, updatedAt: new Date().toISOString() },
          partners: nextPartners ?? partners,
        };
      });
    },
    [updateActive]
  );

  const setSnapshots = (updater: (prev: ProjectSnapshot[]) => ProjectSnapshot[]) =>
    updateActive((proj) => ({ proj: { ...proj, snapshots: updater(proj.snapshots) } }));

  const setAuditLogs = (updater: (prev: AuditLogEntry[]) => AuditLogEntry[]) =>
    updateActive((proj) => ({ proj: { ...proj, auditLogs: updater(proj.auditLogs) } }));

  const appendLog = (
    category: AuditCategory,
    summaryAr: string,
    summaryEn: string,
    entityRef?: string,
    amountFormatted?: string
  ) => {
    const entry: AuditLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      category,
      summaryAr,
      summaryEn,
      entityRef,
      amountFormatted,
    };
    setAuditLogs((prev) => [entry, ...prev]);
  };

  /** Captures the active project + partner directory so a delete can be undone. */
  const captureUndo = () => {
    const projectId = ws.activeId;
    const savedState = activeProject.state;
    const savedPartners = ws.partners;
    return () => {
      setWs((prev) => ({
        ...prev,
        partners: savedPartners,
        projects: prev.projects.map((p) =>
          p.id === projectId ? { ...p, state: savedState, updatedAt: new Date().toISOString() } : p
        ),
      }));
    };
  };

  const deletedToast = (message: string, restore: () => void, logRef?: string) => {
    toast(message, {
      actionLabel: L('تراجع', 'Undo'),
      onAction: () => {
        restore();
        appendLog('project', 'تراجع عن عملية حذف', 'Undid a delete', logRef);
        toast(L('تم التراجع واستعادة البيانات.', 'Restored.'));
      },
    });
  };

  // ---------------- Mobile nav / pending alert actions ----------------
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(AlertActionTarget & { nonce: number }) | null>(
    null
  );

  // ---------------- Project info & BOQ ----------------
  const handleUpdateProjectInfo = (info: ProjectInfo) => {
    setProjectState((prev) => ({ ...prev, projectInfo: info }));
    appendLog(
      'project',
      `تم تحديث بيانات المشروع (${info.quotationRef} - ${info.projectNameAr})`,
      `Updated project details (${info.quotationRef} - ${info.projectNameEn})`,
      info.quotationRef
    );
  };

  const handleSaveBoqItem = (item: BoqItem) => {
    const exists = projectState.boqItems.some((b) => b.id === item.id);
    setProjectState((prev) => ({
      ...prev,
      boqItems: exists ? prev.boqItems.map((b) => (b.id === item.id ? item : b)) : [...prev.boqItems, item],
    }));
    appendLog(
      'boq',
      exists
        ? `تعديل بند جدول الكميات ${item.itemCode} (${item.descriptionAr})`
        : `إضافة بند جديد لجدول الكميات ${item.itemCode} (${item.descriptionAr})`,
      exists
        ? `Updated BOQ item ${item.itemCode} (${item.descriptionEn})`
        : `Added new BOQ item ${item.itemCode} (${item.descriptionEn})`,
      item.itemCode,
      formatCurrency(round2(item.contractQty * item.sellRateExclVat), currency)
    );
  };

  /** Deleting an item also removes everything recorded against it (undo available). */
  const handleDeleteBoqItem = (id: string) => {
    const target = projectState.boqItems.find((b) => b.id === id);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      boqItems: prev.boqItems.filter((b) => b.id !== id),
      materialRecipes: prev.materialRecipes.filter((m) => m.boqItemId !== id),
      supplyDeliveries: prev.supplyDeliveries.filter((d) => d.boqItemId !== id),
      progressMeasurements: prev.progressMeasurements.filter((p) => p.boqItemId !== id),
      subcontractorPayments: (prev.subcontractorPayments ?? []).map((p) =>
        p.boqItemId === id ? { ...p, boqItemId: undefined } : p
      ),
    }));
    if (target) {
      appendLog(
        'boq',
        `حذف البند ${target.itemCode} وكل ما سُجّل عليه (مواد، توريدات، قياسات)`,
        `Deleted BOQ item ${target.itemCode} with its materials, deliveries and measurements`,
        target.itemCode
      );
      deletedToast(L(`تم حذف البند ${target.itemCode}.`, `Deleted ${target.itemCode}.`), restore, target.itemCode);
    }
  };

  const handleSaveMaterial = (mat: MaterialRecipeItem) => {
    const exists = projectState.materialRecipes.some((m) => m.id === mat.id);
    const boq = projectState.boqItems.find((b) => b.id === mat.boqItemId);
    setProjectState((prev) => ({
      ...prev,
      materialRecipes: exists
        ? prev.materialRecipes.map((m) => (m.id === mat.id ? mat : m))
        : [...prev.materialRecipes, mat],
    }));
    appendLog(
      'boq',
      `${exists ? 'تعديل' : 'إضافة'} مادة "${mat.materialName}" في البند ${boq?.itemCode ?? ''}`,
      `${exists ? 'Updated' : 'Added'} material "${mat.materialName}" on BOQ ${boq?.itemCode ?? ''}`,
      boq?.itemCode,
      formatCurrency(round2(mat.qtyPerBoqUnit * mat.approvedUnitPriceExclVat), currency)
    );
  };

  const handleDeleteMaterial = (id: string) => {
    const mat = projectState.materialRecipes.find((m) => m.id === id);
    const boq = projectState.boqItems.find((b) => b.id === mat?.boqItemId);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      materialRecipes: prev.materialRecipes.filter((m) => m.id !== id),
      supplyDeliveries: prev.supplyDeliveries.filter((d) => d.materialId !== id),
    }));
    if (mat) {
      appendLog(
        'boq',
        `حذف المادة "${mat.materialName}" من البند ${boq?.itemCode ?? ''}`,
        `Removed material "${mat.materialName}" from BOQ ${boq?.itemCode ?? ''}`,
        boq?.itemCode
      );
      deletedToast(L(`تم حذف المادة "${mat.materialName}".`, `Deleted "${mat.materialName}".`), restore);
    }
  };

  const handleSavePartner = (partner: PartnerProfile) => {
    const trimmed = partner.name.trim();
    if (!trimmed) return;
    const isEdit = ws.partners.some(
      (p) => p.id === partner.id || (p.role === partner.role && p.name.trim() === trimmed)
    );
    setWs((prev) => ({ ...prev, partners: upsertPartnerList(prev.partners, partner) }));
    const roleAr = partner.role === 'subcontractor' ? 'المقاول' : 'المورد';
    const roleEn = partner.role === 'subcontractor' ? 'subcontractor' : 'supplier';
    appendLog(
      'project',
      `${isEdit ? 'تحديث' : 'إضافة'} بيانات ${roleAr} "${trimmed}" في دليل الشركاء`,
      `${isEdit ? 'Updated' : 'Added'} ${roleEn} "${trimmed}" in partner directory`,
      trimmed
    );
  };

  const handleBulkAssign = (payload: {
    boqItemIds: string[];
    subcontractorName?: string;
    laborUnitRate?: number;
    laborSplits?: LaborSplit[];
    clearSplits?: boolean;
    supplierName?: string;
    applyToMaterials: boolean;
    newSubcontractorProfile?: PartnerProfile;
    newSupplierProfile?: PartnerProfile;
  }) => {
    const idSet = new Set(payload.boqItemIds);
    if (idSet.size === 0) return;

    setProjectState((prev) => {
      let nextPartners = prev.partners ?? [];
      if (payload.newSubcontractorProfile) {
        nextPartners = upsertPartnerList(nextPartners, payload.newSubcontractorProfile);
      }
      if (payload.newSupplierProfile) {
        nextPartners = upsertPartnerList(nextPartners, payload.newSupplierProfile);
      }

      return {
        ...prev,
        partners: nextPartners,
        boqItems: prev.boqItems.map((b) => {
          if (!idSet.has(b.id)) return b;
          const nextSplits =
            payload.laborSplits && payload.laborSplits.length > 0 && payload.boqItemIds.length === 1
              ? payload.laborSplits
              : payload.clearSplits && payload.boqItemIds.length === 1
              ? undefined
              : b.laborSplits;

          const nextLaborName =
            nextSplits && nextSplits.length > 0
              ? nextSplits[0].subcontractorName
              : payload.subcontractorName
              ? payload.subcontractorName
              : b.laborSubcontractorName;

          const nextLaborRate =
            nextSplits && nextSplits.length > 0
              ? getEffectiveLaborUnitRate({ ...b, laborSplits: nextSplits })
              : payload.laborUnitRate !== undefined
              ? payload.laborUnitRate
              : b.laborUnitRate;

          return {
            ...b,
            laborSubcontractorName: nextLaborName,
            laborUnitRate: nextLaborRate,
            laborSplits: nextSplits,
            primarySupplierName:
              payload.supplierName && b.scopeType !== 'Labor Only'
                ? payload.supplierName
                : b.primarySupplierName,
          };
        }),
        materialRecipes:
          payload.supplierName && payload.applyToMaterials
            ? prev.materialRecipes.map((m) =>
                idSet.has(m.boqItemId) ? { ...m, assignedSupplierName: payload.supplierName } : m
              )
            : prev.materialRecipes,
      };
    });

    const codes = projectState.boqItems
      .filter((b) => idSet.has(b.id))
      .map((b) => b.itemCode)
      .join(', ');
    const partsAr: string[] = [];
    const partsEn: string[] = [];
    if (payload.laborSplits && payload.laborSplits.length > 0) {
      const splitNames = payload.laborSplits.map((sp) => sp.subcontractorName).join(' + ');
      partsAr.push(`تقسيم المصنعية بين (${splitNames})`);
      partsEn.push(`split labor across (${splitNames})`);
    } else if (payload.subcontractorName) {
      partsAr.push(`المصنعية للمقاول "${payload.subcontractorName}"`);
      partsEn.push(`labor to "${payload.subcontractorName}"`);
    }
    if (payload.supplierName) {
      partsAr.push(`المواد للمورد "${payload.supplierName}"`);
      partsEn.push(`materials to "${payload.supplierName}"`);
    }
    if (partsAr.length > 0) {
      appendLog(
        'boq',
        `إسناد ${partsAr.join(' و')} على البنود: ${codes}`,
        `Assigned ${partsEn.join(' and ')} for BOQ items: ${codes}`,
        codes
      );
      toast(L('تم تحديث الإسناد بنجاح.', 'Assignment updated successfully.'));
    }
  };

  // ---------------- Supply ----------------
  const deliveryTotalIncl = (d: SupplyDelivery) =>
    computeSupplyMetrics({ ...projectState, supplyDeliveries: [d] })[0]?.totalInclVat ??
    round2(d.deliveredQty * d.actualUnitPriceExclVat * (1 + vatRate));

  const handleAddDelivery = (delivery: SupplyDelivery) => {
    const boq = projectState.boqItems.find((b) => b.id === delivery.boqItemId);
    const mat = projectState.materialRecipes.find((m) => m.id === delivery.materialId);
    const totalIncl = deliveryTotalIncl(delivery);
    const initialPaid = round2(delivery.payments.reduce((s, p) => s + p.amountInclVat, 0));

    setProjectState((prev) => ({ ...prev, supplyDeliveries: [delivery, ...prev.supplyDeliveries] }));

    appendLog(
      'supply',
      `تسجيل توريد ${delivery.deliveredQty} ${mat?.unit ?? ''} من ${mat?.materialName ?? ''} عبر المورد ${delivery.supplierName} بتاريخ ${delivery.date}`,
      `Recorded supply of ${delivery.deliveredQty} ${mat?.unit ?? ''} (${mat?.materialName ?? ''}) from ${delivery.supplierName} on ${delivery.date}`,
      boq?.itemCode,
      formatCurrency(totalIncl, currency)
    );
    if (initialPaid > 0) {
      appendLog(
        'payment',
        `تسجيل دفعة سداد بقيمة ${formatCurrency(initialPaid, currency)} للمورد ${delivery.supplierName} بتاريخ ${delivery.date}`,
        `Payment of ${formatCurrency(initialPaid, currency)} recorded for ${delivery.supplierName} on ${delivery.date}`,
        boq?.itemCode,
        formatCurrency(initialPaid, currency)
      );
    }
  };

  /** Edits the delivery details; recorded payments are kept as they are. */
  const handleUpdateDelivery = (delivery: SupplyDelivery) => {
    const before = projectState.supplyDeliveries.find((d) => d.id === delivery.id);
    if (!before) return;
    const mat = projectState.materialRecipes.find((m) => m.id === delivery.materialId);
    const boq = projectState.boqItems.find((b) => b.id === delivery.boqItemId);
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) =>
        d.id === delivery.id ? { ...delivery, payments: d.payments } : d
      ),
    }));
    appendLog(
      'supply',
      `تعديل توريد ${mat?.materialName ?? ''} (${before.date}): الكمية ${before.deliveredQty} ← ${delivery.deliveredQty}، السعر ${before.actualUnitPriceExclVat} ← ${delivery.actualUnitPriceExclVat}`,
      `Edited delivery ${mat?.materialName ?? ''} (${before.date}): qty ${before.deliveredQty} → ${delivery.deliveredQty}, price ${before.actualUnitPriceExclVat} → ${delivery.actualUnitPriceExclVat}`,
      boq?.itemCode,
      formatCurrency(deliveryTotalIncl(delivery), currency)
    );
  };

  const handleDeleteDelivery = (id: string) => {
    const target = projectState.supplyDeliveries.find((d) => d.id === id);
    const mat = projectState.materialRecipes.find((m) => m.id === target?.materialId);
    const restore = captureUndo();
    setProjectState((prev) => ({ ...prev, supplyDeliveries: prev.supplyDeliveries.filter((d) => d.id !== id) }));
    if (target) {
      appendLog(
        'supply',
        `حذف سجل توريد ${mat?.materialName ?? ''} من المورد ${target.supplierName}`,
        `Deleted supply delivery (${mat?.materialName ?? ''}) from ${target.supplierName}`,
        target.date
      );
      deletedToast(L('تم حذف التوريد.', 'Delivery deleted.'), restore);
    }
  };

  const handleAddPayment = (deliveryId: string, payment: PaymentInstallment) => {
    const target = projectState.supplyDeliveries.find((d) => d.id === deliveryId);
    const boq = projectState.boqItems.find((b) => b.id === target?.boqItemId);
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) =>
        d.id === deliveryId ? { ...d, payments: [...d.payments, payment] } : d
      ),
    }));
    appendLog(
      'payment',
      `تسجيل دفعة سداد بقيمة ${formatCurrency(payment.amountInclVat, currency)} للمورد ${target?.supplierName ?? ''} بتاريخ ${payment.date}`,
      `Payment of ${formatCurrency(payment.amountInclVat, currency)} recorded for ${target?.supplierName ?? ''} on ${payment.date}`,
      boq?.itemCode,
      formatCurrency(payment.amountInclVat, currency)
    );
  };

  const handleUpdatePayment = (deliveryId: string, payment: PaymentInstallment) => {
    const target = projectState.supplyDeliveries.find((d) => d.id === deliveryId);
    const before = target?.payments.find((p) => p.id === payment.id);
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) =>
        d.id === deliveryId
          ? { ...d, payments: d.payments.map((p) => (p.id === payment.id ? payment : p)) }
          : d
      ),
    }));
    appendLog(
      'payment',
      `تعديل دفعة المورد ${target?.supplierName ?? ''}: ${formatCurrency(before?.amountInclVat ?? 0, currency)} ← ${formatCurrency(payment.amountInclVat, currency)}`,
      `Edited payment for ${target?.supplierName ?? ''}: ${formatCurrency(before?.amountInclVat ?? 0, currency)} → ${formatCurrency(payment.amountInclVat, currency)}`,
      payment.date,
      formatCurrency(payment.amountInclVat, currency)
    );
  };

  const handleDeletePayment = (deliveryId: string, paymentId: string) => {
    const target = projectState.supplyDeliveries.find((d) => d.id === deliveryId);
    const pay = target?.payments.find((p) => p.id === paymentId);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) =>
        d.id === deliveryId ? { ...d, payments: d.payments.filter((p) => p.id !== paymentId) } : d
      ),
    }));
    if (pay) {
      appendLog(
        'payment',
        `حذف دفعة سداد بقيمة ${formatCurrency(pay.amountInclVat, currency)} للمورد ${target?.supplierName ?? ''}`,
        `Removed payment of ${formatCurrency(pay.amountInclVat, currency)} for ${target?.supplierName ?? ''}`,
        pay.date,
        formatCurrency(pay.amountInclVat, currency)
      );
      deletedToast(L('تم حذف الدفعة.', 'Payment deleted.'), restore);
    }
  };

  /**
   * One payment "on account" to a supplier, spread automatically over that
   * supplier's open invoices, oldest first. Returns false if it exceeds the balance.
   */
  const handleAddSupplierLumpPayment = (
    supplierName: string,
    amountInclVat: number,
    date: string,
    note: string
  ): boolean => {
    const open = computeSupplyMetrics(projectState)
      .filter((sm) => sm.delivery.supplierName === supplierName && sm.remainingBalanceInclVat > 0.005)
      .sort((a, b) => a.delivery.date.localeCompare(b.delivery.date) || a.delivery.id.localeCompare(b.delivery.id));
    const totalOpen = round2(open.reduce((s, sm) => s + sm.remainingBalanceInclVat, 0));
    const amount = round2(amountInclVat);
    if (amount <= 0 || amount > totalOpen + 0.005) return false;

    const groupRef = `lump-${Date.now()}`;
    const allocations = new Map<string, number>();
    let left = amount;
    for (const sm of open) {
      if (left <= 0.005) break;
      const part = round2(Math.min(left, sm.remainingBalanceInclVat));
      allocations.set(sm.delivery.id, part);
      left = round2(left - part);
    }
    let i = 0;
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) => {
        const part = allocations.get(d.id);
        if (!part) return d;
        i += 1;
        return {
          ...d,
          payments: [
            ...d.payments,
            {
              id: `pay-${Date.now()}-${i}`,
              date,
              amountInclVat: part,
              note: note || (lang === 'ar' ? 'دفعة على الحساب' : 'Payment on account'),
              groupRef,
            },
          ],
        };
      }),
    }));
    appendLog(
      'payment',
      `دفعة على الحساب للمورد ${supplierName} بقيمة ${formatCurrency(amount, currency)} وُزّعت على ${allocations.size} فاتورة (الأقدم أولاً)`,
      `Payment on account of ${formatCurrency(amount, currency)} to ${supplierName}, spread over ${allocations.size} invoices (oldest first)`,
      supplierName,
      formatCurrency(amount, currency)
    );
    return true;
  };

  // ---------------- Progress ----------------
  const handleAddMeasurement = (measurement: ProgressMeasurement) => {
    const boq = projectState.boqItems.find((b) => b.id === measurement.boqItemId);
    const payable = getMeasurementPayable(projectState, measurement);
    setProjectState((prev) => ({ ...prev, progressMeasurements: [measurement, ...prev.progressMeasurements] }));
    appendLog(
      'progress',
      `تسجيل قياس إنجاز ${measurement.newlyExecutedQty} ${boq?.unit ?? ''} للبند ${boq?.itemCode ?? ''} (${measurement.subcontractorName}) بتاريخ ${measurement.date}`,
      `Logged progress ${measurement.newlyExecutedQty} ${boq?.unit ?? ''} on ${boq?.itemCode ?? ''} (${measurement.subcontractorName}) on ${measurement.date}`,
      boq?.itemCode,
      formatCurrency(payable.incl, currency)
    );
  };

  const handleUpdateMeasurement = (measurement: ProgressMeasurement) => {
    const before = projectState.progressMeasurements.find((p) => p.id === measurement.id);
    if (!before) return;
    const boq = projectState.boqItems.find((b) => b.id === measurement.boqItemId);
    setProjectState((prev) => ({
      ...prev,
      progressMeasurements: prev.progressMeasurements.map((p) => (p.id === measurement.id ? measurement : p)),
    }));
    appendLog(
      'progress',
      `تعديل قياس إنجاز للبند ${boq?.itemCode ?? ''} (${before.date}): ${before.newlyExecutedQty} ← ${measurement.newlyExecutedQty} ${boq?.unit ?? ''}`,
      `Edited measurement on ${boq?.itemCode ?? ''} (${before.date}): ${before.newlyExecutedQty} → ${measurement.newlyExecutedQty} ${boq?.unit ?? ''}`,
      boq?.itemCode,
      formatCurrency(getMeasurementPayable(projectState, measurement).incl, currency)
    );
  };

  const handleDeleteMeasurement = (id: string) => {
    const target = projectState.progressMeasurements.find((p) => p.id === id);
    const boq = projectState.boqItems.find((b) => b.id === target?.boqItemId);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      progressMeasurements: prev.progressMeasurements.filter((p) => p.id !== id),
    }));
    if (target) {
      appendLog(
        'progress',
        `حذف قياس إنجاز للبند ${boq?.itemCode ?? ''} بتاريخ ${target.date}`,
        `Deleted progress measurement on ${boq?.itemCode ?? ''} (${target.date})`,
        boq?.itemCode
      );
      deletedToast(L('تم حذف القياس.', 'Measurement deleted.'), restore);
    }
  };

  // ---------------- Subcontractor payments ----------------
  const handleAddSubcontractorPayment = (payment: SubcontractorPayment) => {
    const boq = payment.boqItemId ? projectState.boqItems.find((b) => b.id === payment.boqItemId) : undefined;
    setProjectState((prev) => ({
      ...prev,
      subcontractorPayments: [payment, ...(prev.subcontractorPayments ?? [])],
    }));
    appendLog(
      'payment',
      `تسجيل دفعة سداد للمقاول "${payment.subcontractorName}" بقيمة ${formatCurrency(payment.amountInclVat, currency)} بتاريخ ${payment.date}`,
      `Payment of ${formatCurrency(payment.amountInclVat, currency)} recorded for subcontractor "${payment.subcontractorName}" on ${payment.date}`,
      boq?.itemCode ?? payment.date,
      formatCurrency(payment.amountInclVat, currency)
    );
  };

  const handleUpdateSubcontractorPayment = (payment: SubcontractorPayment) => {
    const before = (projectState.subcontractorPayments ?? []).find((p) => p.id === payment.id);
    setProjectState((prev) => ({
      ...prev,
      subcontractorPayments: (prev.subcontractorPayments ?? []).map((p) => (p.id === payment.id ? payment : p)),
    }));
    appendLog(
      'payment',
      `تعديل دفعة المقاول "${payment.subcontractorName}": ${formatCurrency(before?.amountInclVat ?? 0, currency)} ← ${formatCurrency(payment.amountInclVat, currency)}`,
      `Edited payment for "${payment.subcontractorName}": ${formatCurrency(before?.amountInclVat ?? 0, currency)} → ${formatCurrency(payment.amountInclVat, currency)}`,
      payment.date,
      formatCurrency(payment.amountInclVat, currency)
    );
  };

  const handleDeleteSubcontractorPayment = (id: string) => {
    const target = (projectState.subcontractorPayments ?? []).find((p) => p.id === id);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      subcontractorPayments: (prev.subcontractorPayments ?? []).filter((p) => p.id !== id),
    }));
    if (target) {
      appendLog(
        'payment',
        `حذف دفعة سداد للمقاول "${target.subcontractorName}" بقيمة ${formatCurrency(target.amountInclVat, currency)}`,
        `Removed payment of ${formatCurrency(target.amountInclVat, currency)} for subcontractor "${target.subcontractorName}"`,
        target.date,
        formatCurrency(target.amountInclVat, currency)
      );
      deletedToast(L('تم حذف الدفعة.', 'Payment deleted.'), restore);
    }
  };

  // ---------------- Petty cash ----------------
  const handleIssueCustody = (custody: PettyCashCustody) => {
    setProjectState((prev) => ({ ...prev, pettyCashCustodies: [custody, ...prev.pettyCashCustodies] }));
    appendLog(
      'petty_cash',
      `إصدار عهدة ${custody.custodyRef} للمشرف ${custody.supervisorName} بتاريخ ${custody.date}`,
      `Issued custody ${custody.custodyRef} to ${custody.supervisorName} on ${custody.date}`,
      custody.custodyRef,
      formatCurrency(custody.issuedAmountInclVat, currency)
    );
  };

  const handleUpdateCustody = (custody: PettyCashCustody) => {
    const before = projectState.pettyCashCustodies.find((c) => c.id === custody.id);
    setProjectState((prev) => ({
      ...prev,
      pettyCashCustodies: prev.pettyCashCustodies.map((c) =>
        c.id === custody.id
          ? {
              ...c,
              custodyRef: custody.custodyRef,
              date: custody.date,
              supervisorName: custody.supervisorName,
              issuedAmountInclVat: custody.issuedAmountInclVat,
              notes: custody.notes,
            }
          : c
      ),
    }));
    appendLog(
      'petty_cash',
      `تعديل العهدة ${custody.custodyRef}: ${formatCurrency(before?.issuedAmountInclVat ?? 0, currency)} ← ${formatCurrency(custody.issuedAmountInclVat, currency)}`,
      `Edited custody ${custody.custodyRef}: ${formatCurrency(before?.issuedAmountInclVat ?? 0, currency)} → ${formatCurrency(custody.issuedAmountInclVat, currency)}`,
      custody.custodyRef,
      formatCurrency(custody.issuedAmountInclVat, currency)
    );
  };

  const handleSettleCustody = (custodyId: string, mode: 'Settled' | 'Carried Forward') => {
    const cust = projectState.pettyCashCustodies.find((c) => c.id === custodyId);
    if (!cust) return;
    const spent = round2(
      projectState.pettyCashExpenses
        .filter((e) => e.custodyId === custodyId)
        .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
    );
    const remaining = round2(Math.max(0, cust.issuedAmountInclVat - spent));
    const restore = captureUndo();

    setProjectState((prev) => ({
      ...prev,
      pettyCashCustodies: prev.pettyCashCustodies.map((c) =>
        c.id === custodyId
          ? {
              ...c,
              status: mode,
              settledAmountInclVat: spent,
              carriedForwardAmountInclVat: mode === 'Carried Forward' ? remaining : 0,
              settlementDate: todayLocal(),
            }
          : c
      ),
    }));

    appendLog(
      'petty_cash',
      mode === 'Settled'
        ? `تصفية وإغلاق العهدة ${cust.custodyRef} (المصروف: ${formatCurrency(spent, currency)})`
        : `ترحيل رصيد العهدة ${cust.custodyRef} المتبقي (${formatCurrency(remaining, currency)}) على ذمة المشرف`,
      mode === 'Settled'
        ? `Settled and closed custody ${cust.custodyRef} (Spent: ${formatCurrency(spent, currency)})`
        : `Carried forward balance of ${formatCurrency(remaining, currency)} on custody ${cust.custodyRef}`,
      cust.custodyRef,
      formatCurrency(mode === 'Settled' ? spent : remaining, currency)
    );
    toast(
      mode === 'Settled' ? L('تم إغلاق العهدة.', 'Custody settled.') : L('تم ترحيل الرصيد.', 'Balance carried forward.'),
      { actionLabel: L('تراجع', 'Undo'), onAction: restore }
    );
  };

  const handleAddExpense = (expense: PettyCashExpense) => {
    const cust = projectState.pettyCashCustodies.find((c) => c.id === expense.custodyId);
    setProjectState((prev) => ({ ...prev, pettyCashExpenses: [expense, ...prev.pettyCashExpenses] }));
    appendLog(
      'petty_cash',
      `تسجيل مصروف نثري "${expense.description}" على العهدة ${cust?.custodyRef ?? ''} بتاريخ ${expense.date}`,
      `Recorded petty cash expense "${expense.description}" under ${cust?.custodyRef ?? ''} on ${expense.date}`,
      cust?.custodyRef,
      formatCurrency(expenseInclVat(expense, vatRate), currency)
    );
  };

  const handleUpdateExpense = (expense: PettyCashExpense) => {
    const before = projectState.pettyCashExpenses.find((e) => e.id === expense.id);
    setProjectState((prev) => ({
      ...prev,
      pettyCashExpenses: prev.pettyCashExpenses.map((e) => (e.id === expense.id ? expense : e)),
    }));
    appendLog(
      'petty_cash',
      `تعديل مصروف "${expense.description}": ${formatCurrency(before ? expenseInclVat(before, vatRate) : 0, currency)} ← ${formatCurrency(expenseInclVat(expense, vatRate), currency)}`,
      `Edited expense "${expense.description}": ${formatCurrency(before ? expenseInclVat(before, vatRate) : 0, currency)} → ${formatCurrency(expenseInclVat(expense, vatRate), currency)}`,
      expense.receiptRef || expense.date,
      formatCurrency(expenseInclVat(expense, vatRate), currency)
    );
  };

  const handleDeleteExpense = (id: string) => {
    const target = projectState.pettyCashExpenses.find((e) => e.id === id);
    const restore = captureUndo();
    setProjectState((prev) => ({ ...prev, pettyCashExpenses: prev.pettyCashExpenses.filter((e) => e.id !== id) }));
    if (target) {
      appendLog(
        'petty_cash',
        `حذف مصروف نثري "${target.description}"`,
        `Deleted petty cash expense "${target.description}"`,
        target.receiptRef || target.date
      );
      deletedToast(L('تم حذف المصروف.', 'Expense deleted.'), restore);
    }
  };

  // ---------------- Snapshots ----------------
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [snapshotNameInput, setSnapshotNameInput] = useState('');
  const [snapshotNoteInput, setSnapshotNoteInput] = useState('');

  const autoSnapshot = (reasonAr: string, reasonEn: string) => {
    const snap = {
      ...makeSnapshot(projectState, L(`نسخة تلقائية — ${reasonAr}`, `Auto backup — ${reasonEn}`), ''),
      id: `snap-auto-${Date.now()}`,
    };
    setSnapshots((prev) => pushSnapshot(prev, snap));
  };

  const openSaveSnapshotModal = () => {
    setSnapshotNameInput(L(`لقطة ${nowLocalLabel()}`, `Snapshot ${nowLocalLabel()}`));
    setSnapshotNoteInput('');
    setSnapshotModalOpen(true);
  };

  const handleCreateSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const snapshot = makeSnapshot(
      projectState,
      snapshotNameInput.trim() || `Snapshot ${todayLocal()}`,
      snapshotNoteInput.trim()
    );
    setSnapshots((prev) => pushSnapshot(prev, snapshot));
    setSnapshotModalOpen(false);
    appendLog(
      'snapshot',
      `حفظ لقطة مشروع جديدة "${snapshot.name}"`,
      `Saved project snapshot "${snapshot.name}"`,
      snapshot.summary.quotationRef,
      formatCurrency(snapshot.summary.expectedProfitInclVat, currency)
    );
    toast(t(lang, 'snapshotSavedToast'));
  };

  const handleRestoreSnapshot = (snapshot: ProjectSnapshot) => {
    autoSnapshot('قبل استعادة لقطة', 'before restoring a snapshot');
    const restored: ProjectState = JSON.parse(JSON.stringify(snapshot.projectState));
    setWs((prev) => ({ ...prev, partners: mergePartnerDirectories(prev.partners, restored.partners) }));
    setProjectState((prev) => ({ ...restored, partners: prev.partners }));
    appendLog(
      'snapshot',
      `استعادة حالة المشروع من اللقطة "${snapshot.name}" (تم حفظ نسخة تلقائية من الوضع السابق)`,
      `Restored project from snapshot "${snapshot.name}" (previous state auto-saved)`,
      snapshot.summary.quotationRef
    );
    toast(L('تمت الاستعادة. الوضع السابق محفوظ كنسخة تلقائية في قائمة اللقطات.', 'Restored. The previous state was saved as an automatic snapshot.'));
  };

  const handleDeleteSnapshot = (id: string) => {
    const target = snapshots.find((s) => s.id === id);
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
    if (target) {
      appendLog('snapshot', `حذف اللقطة المحفوظة "${target.name}"`, `Deleted saved snapshot "${target.name}"`, target.summary.quotationRef);
    }
  };

  // ---------------- Excel export / import ----------------
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{
    state: ProjectState;
    logs: AuditLogEntry[];
    fileName: string;
  } | null>(null);

  const handleExportFullExcel = async () => {
    try {
      const { exportFullProjectWorkbook } = await loadExcel();
      exportFullProjectWorkbook(projectState, auditLogs);
      appendLog(
        'excel',
        `تصدير قاعدة بيانات المشروع الكاملة بصيغة Excel`,
        `Exported full project Excel workbook`,
        projectState.projectInfo.quotationRef
      );
    } catch {
      toast(L('تعذر تصدير الملف.', 'Export failed.'), { type: 'error' });
    }
  };

  const handleImportFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { importFullProjectWorkbook } = await loadExcel();
      const { state: importedState, importedAuditLogs } = await importFullProjectWorkbook(file);
      setPendingImport({ state: importedState, logs: importedAuditLogs, fileName: file.name });
    } catch {
      toast(t(lang, 'importError'), { type: 'error' });
    }
  };

  const importAsNewProject = () => {
    if (!pendingImport) return;
    const { state: imported, logs, fileName } = pendingImport;
    const newId = `proj-${Date.now()}`;
    const { partners: importedPartners, ...rest } = imported;
    const newProject: WorkspaceProject = {
      id: newId,
      state: rest,
      snapshots: [],
      auditLogs: [
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          category: 'excel',
          summaryAr: `إنشاء المشروع من ملف الإكسل "${fileName}"`,
          summaryEn: `Created project from Excel file "${fileName}"`,
          entityRef: imported.projectInfo.quotationRef,
        },
        ...logs,
      ],
      updatedAt: new Date().toISOString(),
    };
    setWs((prev) => ({
      ...prev,
      partners: mergePartnerDirectories(prev.partners, importedPartners),
      projects: [...prev.projects, newProject],
      activeId: newId,
    }));
    setPendingImport(null);
    navigate('overview');
    toast(L('تم استيراد الملف كمشروع جديد.', 'Imported as a new project.'));
  };

  const importReplaceCurrent = () => {
    if (!pendingImport) return;
    const { state: imported, logs, fileName } = pendingImport;
    autoSnapshot('قبل الاستيراد من إكسل', 'before Excel import');
    setWs((prev) => ({ ...prev, partners: mergePartnerDirectories(prev.partners, imported.partners) }));
    setProjectState((prev) => ({ ...imported, partners: prev.partners }));
    if (logs.length > 0) {
      setAuditLogs((prev) => {
        const ids = new Set(prev.map((l) => l.id));
        return [...prev, ...logs.filter((l) => !ids.has(l.id))].sort((a, b) =>
          b.timestamp.localeCompare(a.timestamp)
        );
      });
    }
    appendLog(
      'excel',
      `استبدال بيانات المشروع من الملف "${fileName}" (تم حفظ نسخة تلقائية قبل الاستبدال)`,
      `Replaced project data from "${fileName}" (previous state auto-saved)`,
      imported.projectInfo.quotationRef
    );
    setPendingImport(null);
    toast(t(lang, 'importSuccess'));
  };

  const handleResetDemo = async () => {
    const ok = await confirm({
      title: L('استبدال البيانات ببيانات العينة؟', 'Replace data with sample data?'),
      message: L(
        'سيتم حفظ نسخة تلقائية من وضعك الحالي في قائمة اللقطات قبل الاستبدال.',
        'Your current state will be saved as an automatic snapshot first.'
      ),
      confirmLabel: L('استبدال', 'Replace'),
      danger: true,
    });
    if (!ok) return;
    autoSnapshot('قبل استعادة بيانات العينة', 'before loading sample data');
    setProjectState((prev) => ({ ...SAMPLE_PROJECT_STATE, partners: mergePartnerDirectories(prev.partners ?? [], SAMPLE_PROJECT_STATE.partners) }));
    appendLog(
      'project',
      `استعادة بيانات العينة الافتراضية (${SAMPLE_PROJECT_STATE.projectInfo.quotationRef})`,
      `Reset workspace to sample data (${SAMPLE_PROJECT_STATE.projectInfo.quotationRef})`,
      SAMPLE_PROJECT_STATE.projectInfo.quotationRef
    );
    toast(t(lang, 'resetSuccess'));
  };

  // ---------------- Backups ----------------
  const handleDownloadBackup = () => {
    const stamped: WorkspaceData = { ...ws, lastBackupAt: new Date().toISOString() };
    downloadBlob(buildBackupBlob(stamped), `mizan-backup-${toLocalDateString(new Date())}.json`);
    setWs((prev) => ({ ...prev, lastBackupAt: stamped.lastBackupAt }));
    toast(L('تم تنزيل النسخة الاحتياطية. احفظها في مكان آمن (Google Drive أو بريدك).', 'Backup downloaded. Keep it somewhere safe.'));
  };

  const handleRestoreBackup = async (incoming: WorkspaceData) => {
    const ok = await confirm({
      title: L('استعادة كل البيانات من النسخة الاحتياطية؟', 'Restore everything from backup?'),
      message: L(
        `سيتم استبدال كل المشاريع الحالية (${ws.projects.length}) بمحتوى الملف (${incoming.projects.length} مشروع). سننزّل لك نسخة من الوضع الحالي أولاً احتياطاً.`,
        `All current projects (${ws.projects.length}) will be replaced by the file (${incoming.projects.length}). A backup of the current state will be downloaded first.`
      ),
      confirmLabel: L('استعادة', 'Restore'),
      danger: true,
    });
    if (!ok) return;
    downloadBlob(buildBackupBlob(ws), `mizan-before-restore-${toLocalDateString(new Date())}.json`);
    setWs(() => normalizeWorkspace(incoming));
    navigate('overview');
    toast(L('تمت استعادة البيانات من النسخة الاحتياطية.', 'Backup restored.'));
  };

  const daysSinceBackup = ws.lastBackupAt
    ? Math.floor((Date.now() - Date.parse(ws.lastBackupAt)) / 86400000)
    : null;
  const [backupReminderDismissed, setBackupReminderDismissed] = useState(false);
  const showBackupReminder =
    !backupReminderDismissed &&
    (daysSinceBackup === null || daysSinceBackup >= BACKUP_REMINDER_DAYS) &&
    ws.projects.some((p) => p.auditLogs.length > 3);

  // ---------------- Multi-project ----------------
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [newProjNameAr, setNewProjNameAr] = useState('');
  const [newProjNameEn, setNewProjNameEn] = useState('');
  const [newProjRef, setNewProjRef] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [newProjLocation, setNewProjLocation] = useState('');
  const [newProjMode, setNewProjMode] = useState<ProjectMode>('Mixed');
  const [newProjSupervisor, setNewProjSupervisor] = useState('');
  const [newProjStartDate, setNewProjStartDate] = useState(todayLocal());
  const [newProjCurrency, setNewProjCurrency] = useState('SAR');

  const openNewProjectModal = () => {
    const nextIndex = ws.projects.length + 1;
    setNewProjNameAr('');
    setNewProjNameEn('');
    setNewProjRef(`ARK-QT-${new Date().getFullYear()}-${String(nextIndex).padStart(2, '0')}`);
    setNewProjClient('');
    setNewProjLocation('');
    setNewProjMode('Mixed');
    setNewProjSupervisor('');
    setNewProjStartDate(todayLocal());
    setNewProjCurrency(projectState.projectInfo.currency || 'SAR');
    setNewProjectModalOpen(true);
    setMobileNavOpen(false);
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const nameAr = newProjNameAr.trim();
    if (!nameAr) return;
    const newId = `proj-${Date.now()}`;
    const freshState: ProjectState = {
      projectInfo: {
        quotationRef: newProjRef.trim() || `ARK-QT-${ws.projects.length + 1}`,
        projectNameAr: nameAr,
        projectNameEn: newProjNameEn.trim() || nameAr,
        clientName: newProjClient.trim(),
        location: newProjLocation.trim(),
        projectMode: newProjMode,
        currency: newProjCurrency.trim() || 'SAR',
        vatRate: 0.15,
        siteSupervisor: newProjSupervisor.trim(),
        startDate: newProjStartDate,
      },
      boqItems: [],
      materialRecipes: [],
      supplyDeliveries: [],
      progressMeasurements: [],
      pettyCashCustodies: [],
      pettyCashExpenses: [],
      subcontractorPayments: [],
    };
    const proj: WorkspaceProject = {
      id: newId,
      state: freshState,
      snapshots: [],
      auditLogs: createDefaultLog(freshState),
      updatedAt: new Date().toISOString(),
    };
    setWs((prev) => ({ ...prev, projects: [...prev.projects, proj], activeId: newId }));
    setNewProjectModalOpen(false);
    navigate('boq');
    toast(t(lang, 'projectCreatedToast'));
  };

  const switchProject = (id: string) => {
    setWs((prev) => ({ ...prev, activeId: id }));
    setMobileNavOpen(false);
  };

  const handleDeleteCurrentProject = async () => {
    if (ws.projects.length <= 1) return;
    const name = lang === 'ar' ? projectState.projectInfo.projectNameAr : projectState.projectInfo.projectNameEn;
    const ok = await confirm({
      title: L(`حذف المشروع "${name}"؟`, `Delete project "${name}"?`),
      message: L(
        'سيتم حذف المشروع وكل بياناته ولقطاته. يمكنك التراجع خلال ثوانٍ بعد الحذف.',
        'The project, its data and snapshots will be removed. You can undo for a few seconds.'
      ),
      confirmLabel: L('حذف المشروع', 'Delete project'),
      danger: true,
    });
    if (!ok) return;
    const prevWs = ws;
    setWs((prev) => {
      const remaining = prev.projects.filter((p) => p.id !== prev.activeId);
      return { ...prev, projects: remaining, activeId: remaining[0].id };
    });
    navigate('overview');
    toast(t(lang, 'projectDeletedToast'), {
      actionLabel: L('تراجع', 'Undo'),
      onAction: () => setWs(() => prevWs),
    });
  };

  const handleExecuteAlertAction = (target: AlertActionTarget) => {
    setPendingAction({ ...target, nonce: Date.now() });
    navigate(target.tab);
  };

  // ---------------- Navigation model ----------------
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: t(lang, 'navOverview'), icon: LayoutDashboard },
    { id: 'boq', label: t(lang, 'navBoq'), icon: ClipboardList },
    { id: 'supply', label: t(lang, 'navSupply'), icon: PackageCheck },
    { id: 'progress', label: t(lang, 'navProgress'), icon: HardHat },
    { id: 'pettyCash', label: t(lang, 'navPettyCash'), icon: Wallet },
    { id: 'accounts', label: t(lang, 'navAccounts'), icon: Landmark },
    { id: 'reports', label: t(lang, 'navReports'), icon: FileSpreadsheet },
  ];
  const settingsLabel = L('الإعدادات والنسخ الاحتياطي', 'Settings & Backup');
  const currentLabel =
    activeTab === 'audit' ? settingsLabel : navItems.find((n) => n.id === activeTab)?.label ?? '';
  const projectName =
    lang === 'ar' ? projectState.projectInfo.projectNameAr : projectState.projectInfo.projectNameEn;

  useEffect(() => {
    document.title = `${currentLabel} · ${projectName} | ميزان`;
  }, [currentLabel, projectName]);

  const subViewProps = (tab: ActiveTab) => ({
    subView: route.tab === tab ? route.sub : ('home' as SubView),
    onSubViewChange: (sub: SubView) => navigate(tab, sub),
  });

  const NavButton = ({ id, label, Icon }: { id: ActiveTab; label: string; Icon: typeof LayoutDashboard }) => {
    const isActive = activeTab === id;
    return (
      <button
        onClick={() => {
          navigate(id);
          setMobileNavOpen(false);
        }}
        aria-current={isActive ? 'page' : undefined}
        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
          isActive ? 'bg-teal-700 text-slate-50 font-semibold' : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-50'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-50' : 'text-slate-400'}`} />
        <span className="truncate">{label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {mobileNavOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 start-0 z-50 w-[268px] bg-slate-900 text-slate-100 border-e border-slate-800/80 flex flex-col justify-between transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:translate-x-0 shrink-0 ${
          mobileNavOpen ? 'translate-x-0' : lang === 'ar' ? 'translate-x-full lg:translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="h-16 px-5 border-b border-slate-800/90 flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-teal-700/20 border border-teal-600/40 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4 text-teal-400" />
              </div>
              <span className="text-[15px] font-bold tracking-tight text-slate-50 truncate">{t(lang, 'appName')}</span>
            </div>
            <button
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-100 rounded-md"
              aria-label={L('إغلاق القائمة', 'Close menu')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-3.5 border-b border-slate-800/80 space-y-2.5 bg-slate-950/35">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-400">{t(lang, 'currentProjectLabel')}</span>
              <button
                type="button"
                onClick={openNewProjectModal}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-300 bg-teal-950/90 border border-teal-700/50 hover:bg-teal-900/70 rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>{t(lang, 'newProjectBtn')}</span>
              </button>
            </div>
            <select
              value={activeProject.id}
              onChange={(e) => switchProject(e.target.value)}
              aria-label={t(lang, 'currentProjectLabel')}
              className="w-full px-2.5 py-2 text-xs font-semibold text-slate-100 !bg-slate-800/90 border border-slate-700/90 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
            >
              {ws.projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {lang === 'ar' ? proj.state.projectInfo.projectNameAr : proj.state.projectInfo.projectNameEn}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-mono-num text-teal-400 font-semibold truncate">{projectState.projectInfo.quotationRef}</span>
              <span className="text-slate-400 shrink-0">
                {projectState.boqItems.length} {L('بند', 'items')}
              </span>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => (
              <NavButton key={item.id} id={item.id} label={item.label} Icon={item.icon} />
            ))}
            <div className="my-2 border-t border-slate-800/80" />
            <NavButton id="audit" label={settingsLabel} Icon={Settings} />
          </nav>
        </div>

        <div className="px-3.5 py-2.5 border-t border-slate-800/70 text-[11px] text-slate-500 flex items-center justify-between">
          <span>{projectState.projectInfo.currency || 'SAR'}</span>
          <span>{L('البيانات محفوظة على هذا الجهاز', 'Data stored on this device')}</span>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 bg-slate-50 shrink-0"
              aria-label={L('فتح القائمة', 'Open menu')}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-slate-900 text-sm truncate">{currentLabel}</div>
              <div className="text-[11px] text-slate-500 truncate">{projectName}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SaveIndicator lang={lang} status={saveStatus} onClickError={() => navigate('audit')} />
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={handleImportFileChosen} className="hidden" />
            <button
              onClick={() => fileInputRef.current?.click()}
              title={t(lang, 'importExcel')}
              aria-label={t(lang, 'importExcel')}
              className="inline-flex items-center gap-1.5 p-2 md:px-3 md:py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t(lang, 'importExcel')}</span>
            </button>
            <button
              onClick={handleExportFullExcel}
              title={t(lang, 'exportExcel')}
              aria-label={t(lang, 'exportExcel')}
              className="inline-flex items-center gap-1.5 p-2 md:px-3 md:py-1.5 text-xs font-semibold text-slate-50 bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t(lang, 'exportExcel')}</span>
            </button>
            <button
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1.5 p-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'langSwitch')}</span>
            </button>
          </div>
        </header>

        {(saveStatus.kind === 'error' || showBackupReminder) && (
          <div className="no-print px-4 sm:px-8 pt-4 max-w-[1440px] w-full mx-auto space-y-2">
            {saveStatus.kind === 'error' && (
              <div className="px-4 py-3 rounded-xl border bg-red-50 border-red-200 text-red-900 text-sm flex flex-wrap items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <CloudOff className="w-4 h-4 shrink-0" />
                  {L(
                    'تعذّر حفظ آخر التعديلات على هذا الجهاز. لا تغلق الصفحة ونزّل نسخة احتياطية الآن.',
                    'Could not save the latest changes on this device. Keep the page open and download a backup now.'
                  )}
                </span>
                <div className="flex gap-2">
                  <button onClick={flushSave} className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-300 rounded-lg">
                    {L('إعادة المحاولة', 'Retry')}
                  </button>
                  <button onClick={handleDownloadBackup} className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg">
                    {L('تنزيل نسخة احتياطية', 'Download backup')}
                  </button>
                </div>
              </div>
            )}
            {saveStatus.kind !== 'error' && showBackupReminder && (
              <div className="px-4 py-2.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {daysSinceBackup === null
                    ? L('لم تنزّل أي نسخة احتياطية بعد. البيانات محفوظة في هذا المتصفح فقط، ومسح بيانات المتصفح يحذفها.', 'No backup downloaded yet. Data lives only in this browser.')
                    : L(`آخر نسخة احتياطية قبل ${daysSinceBackup} يوم.`, `Last backup was ${daysSinceBackup} days ago.`)}
                </span>
                <div className="flex gap-2">
                  <button onClick={handleDownloadBackup} className="px-3 py-1.5 font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
                    {L('تنزيل نسخة الآن', 'Back up now')}
                  </button>
                  <button onClick={() => setBackupReminderDismissed(true)} className="px-2 py-1.5 text-amber-800 hover:underline">
                    {L('لاحقاً', 'Later')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <main key={activeProject.id} className="flex-1 px-4 py-6 sm:px-8 sm:py-7 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewModule state={projectState} lang={lang} onExecuteAlertAction={handleExecuteAlertAction} />
          )}
          {activeTab === 'boq' && (
            <BoqModule
              state={projectState}
              lang={lang}
              onUpdateProjectInfo={handleUpdateProjectInfo}
              onSaveBoqItem={handleSaveBoqItem}
              onDeleteBoqItem={handleDeleteBoqItem}
              onSaveMaterial={handleSaveMaterial}
              onDeleteMaterial={handleDeleteMaterial}
              onSavePartner={handleSavePartner}
              onBulkAssign={handleBulkAssign}
              initialAction={pendingAction?.tab === 'boq' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'supply' && (
            <SupplyModule
              state={projectState}
              lang={lang}
              {...subViewProps('supply')}
              onAddDelivery={handleAddDelivery}
              onUpdateDelivery={handleUpdateDelivery}
              onDeleteDelivery={handleDeleteDelivery}
              onAddPayment={handleAddPayment}
              onUpdatePayment={handleUpdatePayment}
              onDeletePayment={handleDeletePayment}
              onSavePartner={handleSavePartner}
              onExportReport={() => appendLog('excel', 'تصدير تقرير التوريدات', 'Exported supply report', projectState.projectInfo.quotationRef)}
              initialAction={pendingAction?.tab === 'supply' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'progress' && (
            <ProgressModule
              state={projectState}
              lang={lang}
              {...subViewProps('progress')}
              onAddMeasurement={handleAddMeasurement}
              onUpdateMeasurement={handleUpdateMeasurement}
              onDeleteMeasurement={handleDeleteMeasurement}
              onSavePartner={handleSavePartner}
              onExportReport={() => appendLog('excel', 'تصدير تقرير الإنجاز', 'Exported progress report', projectState.projectInfo.quotationRef)}
              initialAction={pendingAction?.tab === 'progress' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'pettyCash' && (
            <PettyCashModule
              state={projectState}
              lang={lang}
              {...subViewProps('pettyCash')}
              onIssueCustody={handleIssueCustody}
              onUpdateCustody={handleUpdateCustody}
              onSettleCustody={handleSettleCustody}
              onAddExpense={handleAddExpense}
              onUpdateExpense={handleUpdateExpense}
              onDeleteExpense={handleDeleteExpense}
              onExportReport={() => appendLog('excel', 'تصدير تقرير العهد', 'Exported petty cash report', projectState.projectInfo.quotationRef)}
              initialAction={pendingAction?.tab === 'pettyCash' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'accounts' && (
            <AccountsModule
              state={projectState}
              lang={lang}
              onAddSubcontractorPayment={handleAddSubcontractorPayment}
              onUpdateSubcontractorPayment={handleUpdateSubcontractorPayment}
              onDeleteSubcontractorPayment={handleDeleteSubcontractorPayment}
              onAddSupplyPayment={handleAddPayment}
              onUpdateSupplyPayment={handleUpdatePayment}
              onDeleteSupplyPayment={handleDeletePayment}
              onAddSupplierLumpPayment={handleAddSupplierLumpPayment}
              onSavePartner={handleSavePartner}
              initialAction={pendingAction?.tab === 'accounts' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsModule
              state={projectState}
              lang={lang}
              onExportReportLogged={(reportNumber) =>
                appendLog(
                  'excel',
                  `تصدير التقرير المخصص رقم ${reportNumber} بصيغة Excel`,
                  `Exported custom Report ${reportNumber} to Excel`,
                  projectState.projectInfo.quotationRef
                )
              }
            />
          )}
          {activeTab === 'audit' && (
            <AuditLogModule
              state={projectState}
              lang={lang}
              snapshots={snapshots}
              auditLogs={auditLogs}
              onOpenSaveSnapshot={openSaveSnapshotModal}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onClearAuditLog={() => setAuditLogs(() => [])}
              onResetDemo={handleResetDemo}
              canDeleteProject={ws.projects.length > 1}
              onDeleteCurrentProject={handleDeleteCurrentProject}
              workspace={ws}
              saveStatusText={
                saveStatus.kind === 'saved' && saveStatus.at
                  ? L(`آخر حفظ ${formatTimeOnly(saveStatus.at)}`, `Last saved ${formatTimeOnly(saveStatus.at)}`)
                  : saveStatus.kind === 'error'
                  ? L('فشل الحفظ', 'Save failed')
                  : L('جارٍ الحفظ…', 'Saving…')
              }
              onDownloadBackup={handleDownloadBackup}
              onRestoreBackup={handleRestoreBackup}
            />
          )}
        </main>
      </div>

      {/* Import choice */}
      <SlideDrawer
        open={!!pendingImport}
        onClose={() => setPendingImport(null)}
        title={L('كيف تريد استيراد الملف؟', 'How should this file be imported?')}
        subtitle={pendingImport?.fileName}
        size="md"
      >
        {pendingImport && (
          <div className="p-6 space-y-4">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm space-y-1">
              <div className="font-bold text-slate-900">
                {lang === 'ar' ? pendingImport.state.projectInfo.projectNameAr : pendingImport.state.projectInfo.projectNameEn}
              </div>
              <div className="text-xs text-slate-600">
                {pendingImport.state.boqItems.length} {L('بند', 'items')} · {pendingImport.state.supplyDeliveries.length}{' '}
                {L('توريد', 'deliveries')} · {pendingImport.state.progressMeasurements.length} {L('قياس', 'measurements')}
              </div>
            </div>
            <button
              type="button"
              onClick={importAsNewProject}
              className="w-full text-start p-4 border-2 border-teal-600 bg-teal-50/60 hover:bg-teal-50 rounded-xl"
            >
              <div className="text-sm font-bold text-teal-900">
                {L('استيراد كمشروع جديد (موصى به)', 'Import as a new project (recommended)')}
              </div>
              <div className="text-xs text-teal-800 mt-1">
                {L('المشروع الحالي يبقى كما هو بدون أي تغيير.', 'The current project stays untouched.')}
              </div>
            </button>
            <button
              type="button"
              onClick={importReplaceCurrent}
              className="w-full text-start p-4 border border-slate-300 hover:border-red-300 hover:bg-red-50/40 rounded-xl"
            >
              <div className="text-sm font-bold text-slate-900">
                {L(`استبدال بيانات "${projectName}"`, `Replace data of "${projectName}"`)}
              </div>
              <div className="text-xs text-slate-600 mt-1">
                {L(
                  'سنحفظ نسخة تلقائية من الوضع الحالي في اللقطات قبل الاستبدال، فتقدر ترجع لها.',
                  'An automatic snapshot of the current state is saved first, so you can go back.'
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setPendingImport(null)}
              className="w-full py-2 text-sm text-slate-600 hover:text-slate-900"
            >
              {t(lang, 'cancel')}
            </button>
          </div>
        )}
      </SlideDrawer>

      {/* Save snapshot */}
      <SlideDrawer
        open={snapshotModalOpen}
        onClose={() => setSnapshotModalOpen(false)}
        title={t(lang, 'saveSnapshotBtn')}
        subtitle={projectState.projectInfo.quotationRef}
        size="md"
      >
        <form onSubmit={handleCreateSnapshot} className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'snapshotName')}</label>
            <input
              type="text"
              required
              value={snapshotNameInput}
              onChange={(e) => setSnapshotNameInput(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">{t(lang, 'snapshotNote')}</label>
            <input
              type="text"
              value={snapshotNoteInput}
              onChange={(e) => setSnapshotNoteInput(e.target.value)}
              placeholder={L('سبب الحفظ أو المرحلة...', 'Milestone or reason...')}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setSnapshotModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {t(lang, 'cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </SlideDrawer>

      {/* New project */}
      <SlideDrawer
        open={newProjectModalOpen}
        onClose={() => setNewProjectModalOpen(false)}
        title={t(lang, 'createNewProjectTitle')}
        subtitle={L('دليل المقاولين والموردين مشترك بين كل المشاريع تلقائياً', 'The partner directory is shared across all projects')}
        size="lg"
      >
        <form onSubmit={handleCreateProject} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={`${t(lang, 'projectNameAr')} *`}>
              <input
                type="text"
                required
                value={newProjNameAr}
                onChange={(e) => setNewProjNameAr(e.target.value)}
                placeholder={L('مثال: مشروع مستودع السلي', 'Arabic project name...')}
                className={INPUT}
              />
            </Field>
            <Field label={t(lang, 'projectNameEn')}>
              <input
                type="text"
                value={newProjNameEn}
                onChange={(e) => setNewProjNameEn(e.target.value)}
                placeholder={L('اختياري', 'Optional')}
                className={INPUT}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t(lang, 'quotationRef')}>
              <input type="text" required value={newProjRef} onChange={(e) => setNewProjRef(e.target.value)} className={`${INPUT} font-mono-num`} />
            </Field>
            <Field label={t(lang, 'projectMode')}>
              <select value={newProjMode} onChange={(e) => setNewProjMode(e.target.value as ProjectMode)} className={INPUT}>
                <option value="Mixed">{t(lang, 'modeMixed')}</option>
                <option value="Supply & Install">{t(lang, 'modeSupplyInstall')}</option>
                <option value="Labor Only">{t(lang, 'modeLaborOnly')}</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t(lang, 'clientName')}>
              <input type="text" value={newProjClient} onChange={(e) => setNewProjClient(e.target.value)} className={INPUT} />
            </Field>
            <Field label={t(lang, 'location')}>
              <input type="text" value={newProjLocation} onChange={(e) => setNewProjLocation(e.target.value)} className={INPUT} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={t(lang, 'siteSupervisor')}>
              <input type="text" value={newProjSupervisor} onChange={(e) => setNewProjSupervisor(e.target.value)} className={INPUT} />
            </Field>
            <Field label={t(lang, 'startDate')}>
              <input type="date" value={newProjStartDate} onChange={(e) => setNewProjStartDate(e.target.value)} className={`${INPUT} font-mono-num`} />
            </Field>
            <Field label={t(lang, 'currency')}>
              <input type="text" value={newProjCurrency} onChange={(e) => setNewProjCurrency(e.target.value)} className={`${INPUT} font-mono-num`} />
            </Field>
          </div>
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setNewProjectModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {t(lang, 'cancel')}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg">
              {t(lang, 'createProjectSubmit')}
            </button>
          </div>
        </form>
      </SlideDrawer>
    </div>
  );
}

const INPUT = 'w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      {children}
    </div>
  );
}

function SaveIndicator({
  lang,
  status,
  onClickError,
}: {
  lang: Language;
  status: SaveStatus;
  onClickError: () => void;
}) {
  if (status.kind === 'error') {
    return (
      <button
        type="button"
        onClick={onClickError}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg"
      >
        <CloudOff className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{lang === 'ar' ? 'لم يُحفظ' : 'Not saved'}</span>
      </button>
    );
  }
  const saving = status.kind === 'saving' || status.kind === 'idle';
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-slate-500"
      title={status.at ? formatTimeOnly(status.at) : undefined}
      aria-live="polite"
    >
      {saving ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
      )}
      <span className="hidden sm:inline">
        {saving ? (lang === 'ar' ? 'جارٍ الحفظ' : 'Saving') : lang === 'ar' ? 'محفوظ' : 'Saved'}
      </span>
    </span>
  );
}
