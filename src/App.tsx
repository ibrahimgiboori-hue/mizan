import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Cloud,
  CloudOff,
  Download,
  Archive,
  Globe,
  HardHat,
  Landmark,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  Settings,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountsModule } from './components/AccountsModule';
import { AuditLogModule } from './components/AuditLogModule';
import { BoqModule } from './components/BoqModule';
import { BudgetPolicyModal } from './components/BudgetPolicyModal';
import { ProjectTools } from './components/ProjectTools';
import { BrandProvider, useBrand } from './components/ui/Brand';
import { DocumentStudioModal } from './components/DocumentStudioModal';
import { OverviewModule } from './components/OverviewModule';
import { PettyCashModule } from './components/PettyCashModule';
import { ProgressModule } from './components/ProgressModule';
import { ReportsModule } from './components/ReportsModule';
import { SupplyModule } from './components/SupplyModule';
import { SlideDrawer } from './components/ui/ArchitecturalKit';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { FeedbackProvider, useFeedback } from './components/ui/Feedback';
import { WorkflowGateProvider } from './components/ui/WorkflowGate';
import { DEMO_KEYS, DEMOS, DemoKey, isDemoProject, loadDemoProject, QA_DEMO_KEYS } from './utils/demoProject';
import { LuxuryDocumentSheet } from './components/ui/LuxuryDocumentSheet';
import { auth } from './firebase';
import { t } from './i18n';
import {
  ActiveTab,
  AlertActionTarget,
  AuditCategory,
  AuditLogEntry,
  BoqItem,
  BudgetPolicy,
  ClientReceipt,
  CompanyProfile,
  DirectExpense,
  DocumentStudioRequest,
  EquipmentRental,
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
  ReportDocumentData,
  SiteSupervisor,
  SubcontractorPayment,
  SupervisorClearancePayload,
  SupplyDelivery,
  VariationOrder,
  VatRemittance,
  WorkspaceData,
  WorkspaceProject,
  ProcurementOrder,
  ProcurementRequest,
} from './types';
import {
  computeAllBoqMetrics,
  computeEquipmentRentalMetrics,
  computePettyCashSummary,
  computeSupplyMetrics,
  DEFAULT_BUDGET_POLICY,
  syncAutoLaborRates,
  expenseInclVat,
  formatCurrency,
  getEffectiveLaborUnitRate,
  getMeasurementPayable,
  inclUnitPrice,
  lineAmounts,
  round2,
} from './utils/calculations';
import {
  loadCloudWorkspace,
  saveCloudWorkspace,
  signInWithGoogle,
  signOutGoogle,
  subscribeCloudWorkspace,
} from './utils/cloudSync';
import { formatTimeOnly, nowLocalLabel, todayLocal, toLocalDateString } from './utils/date';
import {
  buildSupervisorClearanceDocument,
  extractBankDetails,
  extractCompanyDetails,
  ModuleReportKind,
} from './utils/documentBuilder';
import { loadExcel } from './utils/excelLazy';
import { upsertPartnerList } from './utils/partners';
import { computeReportEligibility } from './utils/reportEligibility';
import { generateSerial } from './utils/serials';
import { linesValueExcl, procurementRefs, revisionChanges } from './utils/procurement';
import { buildCustodySettlementDocument, buildProcurementRequestDocument, buildSupplyOrderDocument } from './utils/procurementDocs';
import {
  buildBackupBlob,
  downloadBlob,
  loadWorkspace,
  mergePartnerDirectories,
  normalizeWorkspace,
  requestPersistentStorage,
  saveWorkspace,
} from './utils/storage';
import { getLetterheadMode, printWithPageMargins, storeLetterheadMargins } from './utils/printLayout';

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

/** Empty starter project shown until the user creates their first real project. */
function createBlankProject(): WorkspaceProject {
  const state: ProjectState = {
    projectInfo: {
      quotationRef: '',
      projectNameAr: 'مشروع جديد',
      projectNameEn: 'New project',
      clientName: '',
      location: '',
      projectMode: 'Supply & Install',
      currency: 'SAR',
      vatRate: 0.15,
      siteSupervisor: '',
      startDate: todayLocal(),
      budgetPolicy: { ...DEFAULT_BUDGET_POLICY },
    },
    boqItems: [],
    materialRecipes: [],
    supplyDeliveries: [],
    equipmentRentals: [],
    progressMeasurements: [],
    pettyCashCustodies: [],
    pettyCashExpenses: [],
    supervisors: [],
    subcontractorPayments: [],
    clientReceipts: [],
    projectPartnerNames: { subcontractors: [], suppliers: [] },
  };
  return {
    id: `proj-${Date.now()}`,
    state,
    snapshots: [],
    auditLogs: [],
    updatedAt: new Date().toISOString(),
    isPlaceholder: true,
  };
}

/** True while the starter project has not been used for anything. */
function isUntouchedPlaceholder(p: WorkspaceProject): boolean {
  const s = p.state;
  return Boolean(
    p.isPlaceholder &&
      s.boqItems.length === 0 &&
      s.supplyDeliveries.length === 0 &&
      s.progressMeasurements.length === 0 &&
      s.pettyCashCustodies.length === 0 &&
      (s.directExpenses ?? []).length === 0 &&
      (s.vatRemittances ?? []).length === 0 &&
      (s.variationOrders ?? []).length === 0 &&
      (s.clientReceipts ?? []).length === 0 &&
      (s.subcontractorPayments ?? []).length === 0 &&
      (s.equipmentRentals ?? []).length === 0
  );
}

function createInitialWorkspace(): WorkspaceData {
  const project = createBlankProject();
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
  const { toast, confirm, choose } = useFeedback();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  // ---------------- Persistence & Cloud Sync (IndexedDB + Firestore) ----------------
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: 'idle' });
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<'offline' | 'loading' | 'synced' | 'syncing' | 'error'>('offline');
  const [cloudAuthBusy, setCloudAuthBusy] = useState(false);

  const firstRender = useRef(true);
  const pendingRef = useRef(false);
  const latestWs = useRef(ws);
  latestWs.current = ws;
  const cloudUserRef = useRef<FirebaseUser | null>(null);
  const cloudProjectIdsRef = useRef<Set<string>>(new Set());
  const hasCloudMetaRef = useRef(false);
  const suppressCloudPushRef = useRef(false);

  const flushSave = useCallback(async () => {
    pendingRef.current = false;
    setSaveStatus((s) => ({ ...s, kind: 'saving' }));
    const res = await saveWorkspace(latestWs.current);
    setSaveStatus(
      res.ok
        ? { kind: 'saved', at: new Date().toISOString() }
        : { kind: 'error', detail: res.error }
    );

    const activeCloudUser = cloudUserRef.current;
    if (activeCloudUser && activeCloudUser.emailVerified) {
      if (suppressCloudPushRef.current) {
        suppressCloudPushRef.current = false;
        return;
      }
      setCloudSyncState('syncing');
      try {
        const saved = await saveCloudWorkspace(
          activeCloudUser.uid,
          latestWs.current,
          cloudProjectIdsRef.current,
          hasCloudMetaRef.current
        );
        cloudProjectIdsRef.current = saved.savedProjectIds;
        hasCloudMetaRef.current = saved.hasMeta;
        setCloudSyncState('synced');
      } catch (err) {
        console.error('Cloud sync write failed:', err);
        setCloudSyncState('error');
      }
    }
  }, []);

  useEffect(() => {
    let unsubRemote: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (unsubRemote) {
        unsubRemote();
        unsubRemote = null;
      }
      if (!u || !u.emailVerified) {
        cloudUserRef.current = null;
        setCloudUser(null);
        cloudProjectIdsRef.current = new Set();
        hasCloudMetaRef.current = false;
        setCloudSyncState('offline');
        return;
      }

      cloudUserRef.current = u;
      setCloudUser(u);
      setCloudSyncState('loading');

      try {
        const remoteWs = await loadCloudWorkspace(u.uid);
        if (remoteWs) {
          cloudProjectIdsRef.current = new Set(remoteWs.projects.map((p) => p.id));
          hasCloudMetaRef.current = true;
          suppressCloudPushRef.current = true;
          setWs(() => remoteWs);
          await saveWorkspace(remoteWs);
          setCloudSyncState('synced');
        } else {
          const saved = await saveCloudWorkspace(u.uid, latestWs.current, new Set(), false);
          cloudProjectIdsRef.current = saved.savedProjectIds;
          hasCloudMetaRef.current = saved.hasMeta;
          setCloudSyncState('synced');
        }

        unsubRemote = subscribeCloudWorkspace(u.uid, (incomingWs, incomingIds) => {
          cloudProjectIdsRef.current = incomingIds;
          hasCloudMetaRef.current = true;
          suppressCloudPushRef.current = true;
          setWs(() => incomingWs);
          void saveWorkspace(incomingWs);
          setCloudSyncState('synced');
        });
      } catch (err) {
        console.error('Cloud workspace load failed:', err);
        setCloudSyncState('error');
      }
    });

    return () => {
      unsubAuth();
      if (unsubRemote) unsubRemote();
    };
  }, [setWs]);

  const handleCloudSignIn = async () => {
    setCloudAuthBusy(true);
    try {
      await signInWithGoogle();
      toast(L('تم تفعيل الحفظ والمزامنة السحابية بنجاح.', 'Cloud sync enabled successfully.'));
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      toast(L('تعذر تسجيل الدخول بحساب Google.', 'Could not sign in with Google.'), { type: 'error' });
    } finally {
      setCloudAuthBusy(false);
    }
  };

  const handleCloudSignOut = async () => {
    setCloudAuthBusy(true);
    try {
      await signOutGoogle();
      toast(L('تم تسجيل الخروج.', 'Signed out.'));
    } catch {
      toast(L('تعذر تسجيل الخروج.', 'Sign out failed.'), { type: 'error' });
    } finally {
      setCloudAuthBusy(false);
    }
  };

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      // Persist immediately once so legacy data is migrated to the new store
      flushSave();
      return;
    }
    pendingRef.current = true;
    setSaveStatus((s) => ({ ...s, kind: 'saving' }));
    const h = window.setTimeout(flushSave, 450);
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
    () => ({
      ...activeProject.state,
      partners: ws.partners,
      companyProfile: ws.companyProfile,
    }),
    [activeProject.state, ws.partners, ws.companyProfile]
  );
  const snapshots = activeProject.snapshots;
  const auditLogs = activeProject.auditLogs;
  const generatedReports = activeProject.generatedReports ?? [];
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
        const view: ProjectState = {
          ...proj.state,
          partners,
          companyProfile: latestWs.current.companyProfile,
        };
        // Auto contractor rates follow owner rate, materials and target profit on every change
        const next = syncAutoLaborRates(typeof updater === 'function' ? updater(view) : updater);
        const { partners: nextPartners, companyProfile: _omitCompany, ...rest } = next;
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

  const setGeneratedReports = (updater: (prev: ReportDocumentData[]) => ReportDocumentData[]) =>
    updateActive((proj) => ({
      proj: {
        ...proj,
        generatedReports: updater(proj.generatedReports ?? []),
        updatedAt: new Date().toISOString(),
      },
    }));

  const appendLog = (
    category: AuditCategory,
    summaryAr: string,
    summaryEn: string,
    entityRef?: string,
    amountFormatted?: string,
    serialNo?: string
  ) => {
    setAuditLogs((prev) => {
      const resolvedSerial =
        serialNo ||
        generateSerial(
          'internal',
          prev.map((l) => l.serialNo)
        );
      const entry: AuditLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        category,
        summaryAr,
        summaryEn,
        entityRef,
        serialNo: resolvedSerial,
        amountFormatted,
      };
      return [entry, ...prev];
    });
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

  // ---------------- Mobile nav / pending alert actions / Document Studio & Print ----------------
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(AlertActionTarget & { nonce: number }) | null>(
    null
  );
  const [studioRequest, setStudioRequest] = useState<DocumentStudioRequest | null>(null);
  const [printingDoc, setPrintingDoc] = useState<ReportDocumentData | null>(null);
  const [budgetPolicyOpen, setBudgetPolicyOpen] = useState(false);

  const handleSaveReport = (doc: ReportDocumentData) => {
    setGeneratedReports((prev) => [doc, ...prev.filter((r) => r.id !== doc.id)]);
    appendLog(
      'excel',
      `حفظ "${doc.title}" (${doc.refNumber}) في أرشيف التقارير`,
      `Archived "${doc.title}" (${doc.refNumber})`,
      doc.refNumber,
      undefined,
      doc.refNumber
    );
  };

  const handleDeleteReport = (id: string) => {
    const target = generatedReports.find((r) => r.id === id);
    setGeneratedReports((prev) => prev.filter((r) => r.id !== id));
    if (target) {
      appendLog(
        'excel',
        `حذف "${target.title}" (${target.refNumber}) من الأرشيف`,
        `Deleted archived report "${target.title}" (${target.refNumber})`,
        target.refNumber
      );
      toast(L('تم حذف التقرير من الأرشيف.', 'Report removed from archive.'));
    }
  };

  const handleCreateModuleReport = (kind: ModuleReportKind, sourceTab: ActiveTab) => {
    const elig = computeReportEligibility(projectState);
    if (!elig.moduleReports[kind]?.available) {
      toast(L('لا توجد بيانات متاحة حالياً.', 'No data currently available.'), { type: 'info' });
      return;
    }
    setStudioRequest({ kind: 'module_report', reportKind: kind, sourceTab });
  };

  const handlePrintDocument = useCallback(
    (doc: ReportDocumentData) => {
      const savedLetterhead = getLetterheadMode();
      const needsBank =
        doc.financialDirection === 'receivable' ||
        doc.kind === 'client_claim' ||
        doc.kind === 'contractor_recovery_claim' ||
        doc.kind === 'supplier_recovery_claim' ||
        (doc.kind === 'supervisor_clearance' && (doc.grandTotalValue ?? 0) > 0.01);
      const hydratedBank =
        needsBank && !doc.paymentBankDetails?.iban
          ? extractBankDetails(projectState, {
              ...doc.paymentBankDetails,
              transferRef: doc.paymentBankDetails?.transferRef || doc.refNumber,
            })
          : doc.paymentBankDetails;
      const hydratedCompany =
        needsBank && !doc.companyDetails?.crNumber
          ? extractCompanyDetails(projectState, doc.lang)
          : doc.companyDetails;
      const letterhead = doc.letterheadMode ?? savedLetterhead;
      setPrintingDoc({
        ...doc,
        letterheadMode: letterhead,
        companyDetails: hydratedCompany,
        paymentBankDetails: hydratedBank,
      });
      document.body.dataset.printingDoc = '1';
      const cleanup = () => {
        delete document.body.dataset.printingDoc;
        setPrintingDoc(null);
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.setTimeout(() => {
        printWithPageMargins(letterhead);
      }, 120);
    },
    [projectState]
  );

  // Keep the letterhead safe area where every print and export can read it.
  useEffect(() => {
    storeLetterheadMargins({ topMm: ws.companyProfile?.letterheadTopMm, bottomMm: ws.companyProfile?.letterheadBottomMm });
  }, [ws.companyProfile?.letterheadTopMm, ws.companyProfile?.letterheadBottomMm]);

  const handleUpdateCompanyName = (nameAr: string, nameEn: string) => {
    setProjectState((prev) => ({
      ...prev,
      projectInfo: {
        ...prev.projectInfo,
        companyNameAr: nameAr || prev.projectInfo.companyNameAr,
        companyNameEn: nameEn || prev.projectInfo.companyNameEn,
      },
    }));
  };

  const handleSaveCompanyProfile = (profile: CompanyProfile) => {
    setWs((prev) => ({
      ...prev,
      companyProfile: profile,
    }));
    appendLog(
      'project',
      `تحديث بيانات الشركة والتحويل البنكي (${profile.tradeNameAr || profile.companyCode})`,
      `Updated company profile & bank details (${profile.tradeNameEn || profile.companyCode})`,
      profile.crNumber || profile.companyCode
    );
    toast(
      L(
        'تم حفظ بيانات الشركة.',
        'Company & bank details saved and will appear automatically on financial claims.'
      )
    );
  };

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
      formatCurrency(lineAmounts(item.contractQty, item.sellRateExclVat, vatRate).incl, currency)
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
      formatCurrency(round2(mat.qtyPerBoqUnit * inclUnitPrice(mat.approvedUnitPriceExclVat, vatRate)), currency)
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
    updateActive((proj, partners) => {
      const nextPartners = upsertPartnerList(partners, partner);
      const prevScoped = proj.state.projectPartnerNames ?? { subcontractors: [], suppliers: [] };
      const key = partner.role === 'subcontractor' ? 'subcontractors' : 'suppliers';
      const existingList = prevScoped[key] ?? [];
      const nextList = existingList.includes(trimmed) ? existingList : [...existingList, trimmed];
      return {
        partners: nextPartners,
        proj: {
          ...proj,
          state: {
            ...proj.state,
            projectPartnerNames: { ...prevScoped, [key]: nextList },
          },
          updatedAt: new Date().toISOString(),
        },
      };
    });
    const roleAr = partner.role === 'subcontractor' ? 'المقاول' : 'المورد / المؤجّر';
    const roleEn = partner.role === 'subcontractor' ? 'subcontractor' : 'supplier / lessor';
    appendLog(
      'project',
      `${isEdit ? 'تحديث' : 'إضافة'} بيانات ${roleAr} "${trimmed}" وربطه بالمشروع`,
      `${isEdit ? 'Updated' : 'Added'} ${roleEn} "${trimmed}" and linked to project`,
      trimmed
    );
  };

  const handleSaveBudgetPolicy = (policy: BudgetPolicy) => {
    setProjectState((prev) => ({
      ...prev,
      projectInfo: {
        ...prev.projectInfo,
        budgetPolicy: policy,
      },
    }));
    const firstApproval = !projectState.projectInfo.budgetPolicy?.approvedAt;
    appendLog(
      'project',
      `${firstApproval ? 'اعتماد' : 'تعديل'} ميزانية المشروع: هامش مستهدف ${policy.minProfitPct}%، مواد ${policy.materialsCapPct}%، مصنعية ${policy.laborCapPct}%، معدات ${policy.equipmentCapPct}%، عُهد ${policy.pettyCashCapPct}%`,
      `${firstApproval ? 'Approved' : 'Updated'} project budget: profit ${policy.minProfitPct}%, materials ${policy.materialsCapPct}%, labor ${policy.laborCapPct}%, equipment ${policy.equipmentCapPct}%, petty cash ${policy.pettyCashCapPct}%`,
      projectState.projectInfo.quotationRef
    );
    toast(
      firstApproval
        ? L('تم اعتماد ميزانية المشروع. يمكنك الآن إسناد المقاولين وإضافة المواد.', 'Budget approved. You can now assign contractors and add materials.')
        : L('تم حفظ تعديل الميزانية.', 'Budget changes saved.')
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
            // entering a rate fixes the price; assigning a name alone keeps it automatic
            laborRateMode:
              payload.laborUnitRate !== undefined || (nextSplits && nextSplits.length > 0) ? 'agreed' : b.laborRateMode,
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

  const orderNoOf = (d: SupplyDelivery) =>
    d.orderId ? (projectState.procurementRequests ?? []).find((r) => r.id === d.orderId)?.order?.orderNo : undefined;

  const handleAddDelivery = (delivery: SupplyDelivery) => {
    const boq = projectState.boqItems.find((b) => b.id === delivery.boqItemId);
    const mat = projectState.materialRecipes.find((m) => m.id === delivery.materialId);
    const totalIncl = deliveryTotalIncl(delivery);
    const initialPaid = round2(delivery.payments.reduce((s, p) => s + p.amountInclVat, 0));
    const serialNo =
      delivery.serialNo ||
      generateSerial(
        'supply',
        projectState.supplyDeliveries.map((d) => d.serialNo),
        delivery.date
      );
    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
    ];
    const stampedPayments = delivery.payments.map((p, idx) => ({
      ...p,
      serialNo:
        p.serialNo ||
        generateSerial(
          'payment',
          [...existingPayRefs, ...Array.from({ length: idx }, (_, k) => `PAY-tmp-${k}`)],
          p.date
        ),
    }));
    const stampedDelivery: SupplyDelivery = {
      ...delivery,
      serialNo,
      payments: stampedPayments,
    };

    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: [stampedDelivery, ...prev.supplyDeliveries],
    }));

    appendLog(
      'supply',
      `تسجيل استلام ${delivery.deliveredQty} ${mat?.unit ?? ''} من ${mat?.materialName ?? ''} عبر المورد ${delivery.supplierName} بتاريخ ${delivery.date}${orderNoOf(delivery) ? ` على أمر التوريد ${orderNoOf(delivery)}` : ''}${(delivery.rejectedQty ?? 0) > 0 ? ` — مرفوض تالف ${delivery.rejectedQty} ${mat?.unit ?? ''}` : ''}`,
      `Received ${delivery.deliveredQty} ${mat?.unit ?? ''} (${mat?.materialName ?? ''}) from ${delivery.supplierName} on ${delivery.date}${orderNoOf(delivery) ? ` against order ${orderNoOf(delivery)}` : ''}${(delivery.rejectedQty ?? 0) > 0 ? ` — ${delivery.rejectedQty} rejected as damaged` : ''}`,
      boq?.itemCode,
      formatCurrency(totalIncl, currency),
      serialNo
    );
    if (initialPaid > 0) {
      appendLog(
        'payment',
        `تسجيل دفعة سداد بقيمة ${formatCurrency(initialPaid, currency)} للمورد ${delivery.supplierName} بتاريخ ${delivery.date}`,
        `Payment of ${formatCurrency(initialPaid, currency)} recorded for ${delivery.supplierName} on ${delivery.date}`,
        boq?.itemCode,
        formatCurrency(initialPaid, currency),
        stampedPayments[0]?.serialNo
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
        d.id === delivery.id ? { ...delivery, serialNo: d.serialNo, payments: d.payments } : d
      ),
    }));
    appendLog(
      'supply',
      `تعديل توريد ${mat?.materialName ?? ''} (${before.date}): الكمية ${before.deliveredQty} ← ${delivery.deliveredQty}، السعر ${before.actualUnitPriceExclVat} ← ${delivery.actualUnitPriceExclVat}`,
      `Edited delivery ${mat?.materialName ?? ''} (${before.date}): qty ${before.deliveredQty} → ${delivery.deliveredQty}, price ${before.actualUnitPriceExclVat} → ${delivery.actualUnitPriceExclVat}`,
      boq?.itemCode,
      formatCurrency(deliveryTotalIncl(delivery), currency),
      before.serialNo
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

  // ---------------- Procurement: request for quotation → supply order ----------------
  const procurementRequests = projectState.procurementRequests ?? [];
  const setProcurement = (updater: (prev: ProcurementRequest[]) => ProcurementRequest[]) =>
    setProjectState((prev) => ({ ...prev, procurementRequests: updater(prev.procurementRequests ?? []) }));

  const previewDocument = (doc: ReportDocumentData) => setStudioRequest({ kind: 'preview', document: doc });

  /** New request, or a negotiation revision of an existing one (same number, new date). */
  const handleSaveRequest = (req: ProcurementRequest): ProcurementRequest => {
    const existing = procurementRequests.find((r) => r.id === req.id);
    if (!existing) {
      const requestNo = req.requestNo || generateSerial('rfq', procurementRefs(projectState), req.date);
      const created: ProcurementRequest = { ...req, requestNo, revision: 0, history: [], sentTo: [] };
      setProcurement((prev) => [created, ...prev]);
      appendLog(
        'supply',
        `إنشاء طلب عرض سعر ${requestNo} (${req.lines.length} مادة)`,
        `Created request for quotation ${requestNo} (${req.lines.length} material(s))`,
        requestNo,
        undefined,
        requestNo
      );
      return created;
    }
    const changes = revisionChanges(projectState, existing.lines, req.lines, lang);
    const revised: ProcurementRequest = {
      ...existing,
      lines: req.lines,
      withPrices: req.withPrices,
      notes: req.notes,
      date: req.date,
      revision: existing.revision + 1,
      history: [{ revision: existing.revision, date: existing.date, lines: existing.lines }, ...existing.history],
    };
    setProcurement((prev) => prev.map((r) => (r.id === req.id ? revised : r)));
    appendLog(
      'supply',
      `تعديل طلب عرض السعر ${existing.requestNo} (التعديل ${revised.revision} بتاريخ ${req.date})${changes.length ? ` — ${changes.join('، ')}` : ''}`,
      `Revised request ${existing.requestNo} (revision ${revised.revision}, ${req.date})${changes.length ? ` — ${changes.join(', ')}` : ''}`,
      existing.requestNo,
      undefined,
      existing.requestNo
    );
    return revised;
  };

  const handlePrintRequest = (requestId: string, supplierName: string) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req) return;
    const already = req.sentTo.some((x) => x.supplierName === supplierName && x.revision === req.revision);
    if (!already) {
      setProcurement((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? { ...r, sentTo: [...r.sentTo, { supplierName, date: r.date, revision: r.revision }] }
            : r
        )
      );
      appendLog(
        'supply',
        `إصدار نسخة طلب عرض السعر ${req.requestNo} للمورد ${supplierName}`,
        `Issued request ${req.requestNo} to ${supplierName}`,
        req.requestNo
      );
    }
    previewDocument(buildProcurementRequestDocument(projectState, lang, req, supplierName));
  };

  const handleIssueOrder = (requestId: string, order: Omit<ProcurementOrder, 'orderNo'>) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req) return;
    const orderNo = generateSerial('order', procurementRefs(projectState), order.date);
    const issued: ProcurementRequest = { ...req, order: { ...order, orderNo }, cancelledDate: undefined };
    const matIds = new Set(order.lines.map((l) => l.materialId));
    setProjectState((prev) => ({
      ...prev,
      procurementRequests: (prev.procurementRequests ?? []).map((r) => (r.id === requestId ? issued : r)),
      // The awarded supplier becomes the material's supplier where none was set
      materialRecipes: prev.materialRecipes.map((m) =>
        matIds.has(m.id) && !m.assignedSupplierName?.trim() ? { ...m, assignedSupplierName: order.supplierName } : m
      ),
    }));
    const doc = buildSupplyOrderDocument(projectState, lang, issued);
    setGeneratedReports((prev) => [doc, ...prev.filter((r) => r.id !== doc.id)]);
    appendLog(
      'supply',
      `إصدار أمر توريد ${orderNo} للمورد ${order.supplierName} بناءً على الطلب ${req.requestNo}`,
      `Issued supply order ${orderNo} to ${order.supplierName} from request ${req.requestNo}`,
      req.requestNo,
      formatCurrency(round2(linesValueExcl(order.lines) * (1 + vatRate)), currency),
      orderNo
    );
    previewDocument(doc);
  };

  const handlePrintOrder = (requestId: string) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req?.order) return;
    previewDocument(buildSupplyOrderDocument(projectState, lang, req));
  };

  /** Close an order before full delivery: what is left is no longer expected. */
  const handleCloseOrder = (requestId: string, date: string, note: string) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req?.order) return;
    const restore = captureUndo();
    setProcurement((prev) =>
      prev.map((r) => (r.id === requestId && r.order ? { ...r, order: { ...r.order, closedDate: date, closeNote: note } } : r))
    );
    appendLog(
      'supply',
      `إقفال أمر التوريد ${req.order.orderNo} قبل اكتمال التوريد${note ? ` — ${note}` : ''}`,
      `Closed supply order ${req.order.orderNo} before full delivery${note ? ` — ${note}` : ''}`,
      req.order.orderNo
    );
    toast(L('تم إقفال أمر التوريد.', 'Supply order closed.'), { actionLabel: L('تراجع', 'Undo'), onAction: restore });
  };

  /** An order with no receipts goes back to the request stage. */
  const handleCancelOrder = (requestId: string) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req?.order) return;
    if (projectState.supplyDeliveries.some((d) => d.orderId === requestId)) return;
    const restore = captureUndo();
    setProcurement((prev) => prev.map((r) => (r.id === requestId ? { ...r, order: undefined } : r)));
    setGeneratedReports((prev) => prev.filter((r) => r.id !== `doc-po-${requestId}`));
    appendLog(
      'supply',
      `إلغاء أمر التوريد ${req.order.orderNo} وإعادة الطلب ${req.requestNo} للتفاوض`,
      `Cancelled supply order ${req.order.orderNo}; request ${req.requestNo} reopened`,
      req.order.orderNo
    );
    toast(L('تم إلغاء أمر التوريد.', 'Supply order cancelled.'), { actionLabel: L('تراجع', 'Undo'), onAction: restore });
  };

  const handleDeleteRequest = (requestId: string) => {
    const req = procurementRequests.find((r) => r.id === requestId);
    if (!req || req.order) return;
    const restore = captureUndo();
    setProcurement((prev) => prev.filter((r) => r.id !== requestId));
    appendLog('supply', `حذف طلب عرض السعر ${req.requestNo}`, `Deleted request ${req.requestNo}`, req.requestNo);
    deletedToast(L('تم حذف الطلب.', 'Request deleted.'), restore);
  };

  const handleAddPayment = (deliveryId: string, payment: PaymentInstallment) => {
    const target = projectState.supplyDeliveries.find((d) => d.id === deliveryId);
    const boq = projectState.boqItems.find((b) => b.id === target?.boqItemId);
    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
    ];
    const paySerial = payment.serialNo || generateSerial('payment', existingPayRefs, payment.date);
    const stampedPay: PaymentInstallment = { ...payment, serialNo: paySerial };
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) =>
        d.id === deliveryId ? { ...d, payments: [...d.payments, stampedPay] } : d
      ),
    }));
    appendLog(
      'payment',
      `تسجيل دفعة سداد بقيمة ${formatCurrency(payment.amountInclVat, currency)} للمورد ${target?.supplierName ?? ''} بتاريخ ${payment.date}`,
      `Payment of ${formatCurrency(payment.amountInclVat, currency)} recorded for ${target?.supplierName ?? ''} on ${payment.date}`,
      boq?.itemCode,
      formatCurrency(payment.amountInclVat, currency),
      paySerial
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
   * One payment "on account" to a supplier/lessor, spread automatically over their
   * open supply deliveries AND equipment rentals, oldest first. Returns false if it exceeds the balance.
   */
  const handleAddSupplierLumpPayment = (
    supplierName: string,
    amountInclVat: number,
    date: string,
    note: string
  ): boolean => {
    const open = [
      ...computeSupplyMetrics(projectState)
        .filter((sm) => sm.delivery.supplierName === supplierName && sm.remainingBalanceInclVat > 0.005)
        .map((sm) => ({
          kind: 'supply' as const,
          id: sm.delivery.id,
          date: sm.delivery.date,
          remaining: sm.remainingBalanceInclVat,
        })),
      ...computeEquipmentRentalMetrics(projectState)
        .filter((rm) => rm.rental.lessorName === supplierName && rm.remainingBalanceInclVat > 0.005)
        .map((rm) => ({
          kind: 'rental' as const,
          id: rm.rental.id,
          date: rm.rental.startDate,
          remaining: rm.remainingBalanceInclVat,
        })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const totalOpen = round2(open.reduce((s, item) => s + item.remaining, 0));
    const amount = round2(amountInclVat);
    if (amount <= 0 || amount > totalOpen + 0.005) return false;

    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
    ];
    const paySerial = generateSerial('payment', existingPayRefs, date);
    const groupRef = `lump-${Date.now()}`;
    const supplyAllocations = new Map<string, number>();
    const rentalAllocations = new Map<string, number>();
    let left = amount;
    for (const item of open) {
      if (left <= 0.005) break;
      const part = round2(Math.min(left, item.remaining));
      if (item.kind === 'supply') supplyAllocations.set(item.id, part);
      else rentalAllocations.set(item.id, part);
      left = round2(left - part);
    }
    const totalCount = supplyAllocations.size + rentalAllocations.size;
    let i = 0;
    const payNote = note || (lang === 'ar' ? 'دفعة على الحساب' : 'Payment on account');
    setProjectState((prev) => ({
      ...prev,
      supplyDeliveries: prev.supplyDeliveries.map((d) => {
        const part = supplyAllocations.get(d.id);
        if (!part) return d;
        i += 1;
        return {
          ...d,
          payments: [
            ...d.payments,
            {
              id: `pay-${Date.now()}-${i}`,
              serialNo: paySerial,
              date,
              amountInclVat: part,
              note: payNote,
              groupRef,
            },
          ],
        };
      }),
      equipmentRentals: (prev.equipmentRentals ?? []).map((r) => {
        const part = rentalAllocations.get(r.id);
        if (!part) return r;
        i += 1;
        return {
          ...r,
          payments: [
            ...r.payments,
            {
              id: `rpay-${Date.now()}-${i}`,
              serialNo: paySerial,
              date,
              amountInclVat: part,
              note: payNote,
              groupRef,
            },
          ],
        };
      }),
    }));
    appendLog(
      'payment',
      `دفعة على الحساب للمورد ${supplierName} بقيمة ${formatCurrency(amount, currency)} وُزّعت على ${totalCount} بند مفتوح (الأقدم أولاً)`,
      `Payment on account of ${formatCurrency(amount, currency)} to ${supplierName}, spread over ${totalCount} open items (oldest first)`,
      supplierName,
      formatCurrency(amount, currency),
      paySerial
    );
    return true;
  };

  // ---------------- Equipment Rentals ----------------
  const handleAddRental = (rental: EquipmentRental) => {
    const eqSerial =
      rental.serialNo ||
      generateSerial(
        'equipment',
        (projectState.equipmentRentals ?? []).map((r) => r.serialNo),
        rental.startDate
      );
    const stampedRental: EquipmentRental = { ...rental, serialNo: eqSerial };
    setProjectState((prev) => ({
      ...prev,
      equipmentRentals: [stampedRental, ...(prev.equipmentRentals ?? [])],
    }));
    const rateDesc =
      rental.rateType === 'monthly'
        ? `${formatCurrency(inclUnitPrice(rental.rateExclVat, vatRate), currency)}/${L('شهر', 'mo')}`
        : `${formatCurrency(inclUnitPrice(rental.rateExclVat, vatRate), currency)}/${L('يوم', 'day')}`;
    appendLog(
      'equipment',
      `تسجيل تأجير معدة "${rental.equipmentName}" من "${rental.lessorName}" بدءاً من ${rental.startDate} (${rateDesc})`,
      `Recorded equipment rental "${rental.equipmentName}" from "${rental.lessorName}" starting ${rental.startDate} (${rateDesc})`,
      rental.lessorName,
      formatCurrency(inclUnitPrice(rental.rateExclVat, vatRate), currency),
      eqSerial
    );
  };

  const handleUpdateRental = (rental: EquipmentRental) => {
    setProjectState((prev) => ({
      ...prev,
      equipmentRentals: (prev.equipmentRentals ?? []).map((r) => (r.id === rental.id ? rental : r)),
    }));
    appendLog(
      'equipment',
      rental.returnDate
        ? `تحديث/إعادة المعدة "${rental.equipmentName}" للمؤجّر "${rental.lessorName}" بتاريخ ${rental.returnDate}`
        : `تحديث بيانات تأجير المعدة "${rental.equipmentName}" (${rental.lessorName})`,
      rental.returnDate
        ? `Updated/returned equipment "${rental.equipmentName}" to "${rental.lessorName}" on ${rental.returnDate}`
        : `Updated equipment rental "${rental.equipmentName}" (${rental.lessorName})`,
      rental.lessorName,
      undefined,
      rental.serialNo
    );
  };

  const handleDeleteRental = (id: string) => {
    const target = (projectState.equipmentRentals ?? []).find((r) => r.id === id);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      equipmentRentals: (prev.equipmentRentals ?? []).filter((r) => r.id !== id),
    }));
    if (target) {
      appendLog(
        'equipment',
        `حذف سجل تأجير المعدة "${target.equipmentName}" (${target.lessorName})`,
        `Deleted equipment rental "${target.equipmentName}" (${target.lessorName})`,
        target.lessorName
      );
      deletedToast(L('تم حذف سجل تأجير المعدة.', 'Equipment rental deleted.'), restore);
    }
  };

  const handleAddRentalPayment = (rentalId: string, payment: PaymentInstallment) => {
    const target = (projectState.equipmentRentals ?? []).find((r) => r.id === rentalId);
    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
    ];
    const paySerial = payment.serialNo || generateSerial('payment', existingPayRefs, payment.date);
    const stampedPay: PaymentInstallment = { ...payment, serialNo: paySerial };
    setProjectState((prev) => ({
      ...prev,
      equipmentRentals: (prev.equipmentRentals ?? []).map((r) =>
        r.id === rentalId ? { ...r, payments: [...(r.payments ?? []), stampedPay] } : r
      ),
    }));
    appendLog(
      'payment',
      `تسجيل دفعة إيجار معدة "${target?.equipmentName ?? ''}" للمؤجّر "${target?.lessorName ?? ''}" بقيمة ${formatCurrency(payment.amountInclVat, currency)}`,
      `Recorded rental payment of ${formatCurrency(payment.amountInclVat, currency)} for "${target?.equipmentName ?? ''}" (${target?.lessorName ?? ''})`,
      target?.lessorName,
      formatCurrency(payment.amountInclVat, currency),
      paySerial
    );
  };

  // ---------------- Progress ----------------
  const handleAddMeasurement = (measurement: ProgressMeasurement) => {
    const boq = projectState.boqItems.find((b) => b.id === measurement.boqItemId);
    const payable = getMeasurementPayable(projectState, measurement);
    const progSerial =
      measurement.serialNo ||
      generateSerial(
        'progress',
        projectState.progressMeasurements.map((p) => p.serialNo),
        measurement.date
      );
    const stampedMeasurement: ProgressMeasurement = { ...measurement, serialNo: progSerial };
    setProjectState((prev) => ({
      ...prev,
      progressMeasurements: [stampedMeasurement, ...prev.progressMeasurements],
    }));
    appendLog(
      'progress',
      `تسجيل قياس إنجاز ${measurement.newlyExecutedQty} ${boq?.unit ?? ''} للبند ${boq?.itemCode ?? ''} (${measurement.subcontractorName}) بتاريخ ${measurement.date}`,
      `Logged progress ${measurement.newlyExecutedQty} ${boq?.unit ?? ''} on ${boq?.itemCode ?? ''} (${measurement.subcontractorName}) on ${measurement.date}`,
      boq?.itemCode,
      formatCurrency(payable.incl, currency),
      progSerial
    );
  };

  const handleUpdateMeasurement = (measurement: ProgressMeasurement) => {
    const before = projectState.progressMeasurements.find((p) => p.id === measurement.id);
    if (!before) return;
    const boq = projectState.boqItems.find((b) => b.id === measurement.boqItemId);
    setProjectState((prev) => ({
      ...prev,
      progressMeasurements: prev.progressMeasurements.map((p) =>
        p.id === measurement.id ? { ...measurement, serialNo: p.serialNo } : p
      ),
    }));
    appendLog(
      'progress',
      `تعديل قياس إنجاز للبند ${boq?.itemCode ?? ''} (${before.date}): ${before.newlyExecutedQty} ← ${measurement.newlyExecutedQty} ${boq?.unit ?? ''}`,
      `Edited measurement on ${boq?.itemCode ?? ''} (${before.date}): ${before.newlyExecutedQty} → ${measurement.newlyExecutedQty} ${boq?.unit ?? ''}`,
      boq?.itemCode,
      formatCurrency(getMeasurementPayable(projectState, measurement).incl, currency),
      before.serialNo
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
    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
    ];
    const paySerial = payment.serialNo || generateSerial('payment', existingPayRefs, payment.date);
    const stampedPay: SubcontractorPayment = { ...payment, serialNo: paySerial };
    setProjectState((prev) => ({
      ...prev,
      subcontractorPayments: [stampedPay, ...(prev.subcontractorPayments ?? [])],
    }));
    appendLog(
      'payment',
      `تسجيل دفعة سداد للمقاول "${payment.subcontractorName}" بقيمة ${formatCurrency(payment.amountInclVat, currency)} بتاريخ ${payment.date}`,
      `Payment of ${formatCurrency(payment.amountInclVat, currency)} recorded for subcontractor "${payment.subcontractorName}" on ${payment.date}`,
      boq?.itemCode ?? payment.date,
      formatCurrency(payment.amountInclVat, currency),
      paySerial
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

  // ---------------- Client Receipts (تحصيلات المالك) ----------------
  const handleAddClientReceipt = (receipt: ClientReceipt) => {
    const existingPayRefs = [
      ...projectState.supplyDeliveries.flatMap((d) => d.payments.map((p) => p.serialNo)),
      ...(projectState.equipmentRentals ?? []).flatMap((r) => r.payments.map((p) => p.serialNo)),
      ...(projectState.subcontractorPayments ?? []).map((p) => p.serialNo),
      ...(projectState.clientReceipts ?? []).map((r) => r.serialNo),
    ];
    const serialNo = receipt.serialNo || generateSerial('payment', existingPayRefs, receipt.date);
    const stamped: ClientReceipt = { ...receipt, serialNo };
    setProjectState((prev) => ({
      ...prev,
      clientReceipts: [stamped, ...(prev.clientReceipts ?? [])],
    }));
    appendLog(
      'payment',
      `تسجيل تحصيل دفعة من المالك بقيمة ${formatCurrency(receipt.amountInclVat, currency)}${
        receipt.phaseName ? ` (${receipt.phaseName})` : ''
      }`,
      `Recorded client collection of ${formatCurrency(receipt.amountInclVat, currency)}${
        receipt.phaseName ? ` (Phase: ${receipt.phaseName})` : ''
      }`,
      receipt.phaseName || projectState.projectInfo.clientName,
      formatCurrency(receipt.amountInclVat, currency),
      serialNo
    );
  };

  const handleUpdateClientReceipt = (receipt: ClientReceipt) => {
    const before = (projectState.clientReceipts ?? []).find((r) => r.id === receipt.id);
    setProjectState((prev) => ({
      ...prev,
      clientReceipts: (prev.clientReceipts ?? []).map((r) => (r.id === receipt.id ? receipt : r)),
    }));
    appendLog(
      'payment',
      `تعديل تحصيل المالك: ${formatCurrency(before?.amountInclVat ?? 0, currency)} ← ${formatCurrency(receipt.amountInclVat, currency)}`,
      `Updated client collection: ${formatCurrency(before?.amountInclVat ?? 0, currency)} → ${formatCurrency(receipt.amountInclVat, currency)}`,
      receipt.phaseName || receipt.date,
      formatCurrency(receipt.amountInclVat, currency),
      receipt.serialNo
    );
  };

  const handleDeleteClientReceipt = (id: string) => {
    const target = (projectState.clientReceipts ?? []).find((r) => r.id === id);
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      clientReceipts: (prev.clientReceipts ?? []).filter((r) => r.id !== id),
    }));
    if (target) {
      appendLog(
        'payment',
        `حذف دفعة محصّلة من المالك بقيمة ${formatCurrency(target.amountInclVat, currency)}`,
        `Removed client collection of ${formatCurrency(target.amountInclVat, currency)}`,
        target.phaseName || target.date,
        formatCurrency(target.amountInclVat, currency)
      );
      deletedToast(L('تم حذف التحصيل.', 'Collection deleted.'), restore);
    }
  };

  // ---------------- Petty cash ----------------
  const handleIssueCustody = (custody: PettyCashCustody) => {
    const existingTxnRefs = [
      ...projectState.pettyCashCustodies.map((c) => c.serialNo || c.custodyRef),
      ...projectState.pettyCashExpenses.map((e) => e.serialNo),
      ...(activeProject.auditLogs ?? []).map((a) => a.serialNo),
    ];
    const txnSerial = custody.serialNo || generateSerial('internal', existingTxnRefs, custody.date);
    const stampedCustody: PettyCashCustody = {
      ...custody,
      serialNo: txnSerial,
      custodyRef: custody.custodyRef?.trim() ? custody.custodyRef : txnSerial,
    };
    setProjectState((prev) => ({ ...prev, pettyCashCustodies: [stampedCustody, ...prev.pettyCashCustodies] }));
    appendLog(
      'petty_cash',
      `إصدار عهدة ${stampedCustody.custodyRef} للمشرف ${custody.supervisorName} بتاريخ ${custody.date}`,
      `Issued custody ${stampedCustody.custodyRef} to ${custody.supervisorName} on ${custody.date}`,
      stampedCustody.custodyRef,
      formatCurrency(custody.issuedAmountInclVat, currency),
      txnSerial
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

  const handleSettleCustody = (custodyId: string, mode: 'Settled' | 'Carried Forward', date = todayLocal()) => {
    const cust = projectState.pettyCashCustodies.find((c) => c.id === custodyId);
    if (!cust) return;
    const spent = round2(
      projectState.pettyCashExpenses
        .filter((e) => e.custodyId === custodyId)
        .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
    );
    const remaining = round2(Math.max(0, cust.issuedAmountInclVat - spent));
    const reimbursed = round2(Math.max(0, spent - cust.issuedAmountInclVat));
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
              returnedAmountInclVat: mode === 'Settled' ? remaining : undefined,
              reimbursedAmountInclVat: mode === 'Settled' && reimbursed > 0 ? reimbursed : undefined,
              settlementDate: date,
            }
          : c
      ),
    }));

    appendLog(
      'petty_cash',
      mode === 'Settled'
        ? `تصفية وإغلاق العهدة ${cust.custodyRef} (المصروف: ${formatCurrency(spent, currency)}${remaining > 0 ? ` — المُعاد للخزينة: ${formatCurrency(remaining, currency)}` : ''}${reimbursed > 0 ? ` — المدفوع للمشرف: ${formatCurrency(reimbursed, currency)}` : ''})`
        : `ترحيل رصيد العهدة ${cust.custodyRef} المتبقي (${formatCurrency(remaining, currency)}) على ذمة المشرف`,
      mode === 'Settled'
        ? `Settled and closed custody ${cust.custodyRef} (Spent: ${formatCurrency(spent, currency)}${remaining > 0 ? ` — returned: ${formatCurrency(remaining, currency)}` : ''}${reimbursed > 0 ? ` — reimbursed: ${formatCurrency(reimbursed, currency)}` : ''})`
        : `Carried forward balance of ${formatCurrency(remaining, currency)} on custody ${cust.custodyRef}`,
      cust.custodyRef,
      formatCurrency(mode === 'Settled' ? spent : remaining, currency)
    );
    // The settlement statement is ready to print right away, and kept with the custody and in Reports
    const settledCustody: PettyCashCustody = {
      ...cust,
      status: mode,
      settledAmountInclVat: spent,
      carriedForwardAmountInclVat: mode === 'Carried Forward' ? remaining : 0,
      returnedAmountInclVat: mode === 'Settled' ? remaining : undefined,
      reimbursedAmountInclVat: mode === 'Settled' && reimbursed > 0 ? reimbursed : undefined,
      settlementDate: date,
    };
    const doc = buildCustodySettlementDocument(projectState, lang, settledCustody);
    setGeneratedReports((prev) => [doc, ...prev.filter((r) => r.id !== doc.id)]);
    toast(
      mode === 'Settled' ? L('تم إغلاق العهدة.', 'Custody settled.') : L('تم ترحيل الرصيد.', 'Balance carried forward.'),
      {
        actionLabel: L('تراجع', 'Undo'),
        onAction: () => {
          restore();
          setGeneratedReports((prev) => prev.filter((r) => r.id !== doc.id));
        },
      }
    );
    previewDocument(doc);
  };

  const handlePrintCustodySettlement = (custodyId: string) => {
    const cust = projectState.pettyCashCustodies.find((c) => c.id === custodyId);
    if (!cust || cust.status === 'Active') return;
    previewDocument(buildCustodySettlementDocument(projectState, lang, cust));
  };

  const handleAddDirectExpense = (expense: DirectExpense) => {
    const existingRefs = [
      ...(projectState.directExpenses ?? []).map((e) => e.serialNo),
      ...projectState.pettyCashExpenses.map((e) => e.serialNo),
      ...(activeProject.auditLogs ?? []).map((a) => a.serialNo),
    ];
    const serial = expense.serialNo || generateSerial('internal', existingRefs, expense.date);
    const stamped: DirectExpense = { ...expense, serialNo: serial };
    setProjectState((prev) => ({
      ...prev,
      directExpenses: [stamped, ...(prev.directExpenses ?? [])],
    }));
    appendLog(
      'petty_cash',
      `تسجيل مصروف مباشر / إداري "${expense.description}" بتاريخ ${expense.date}`,
      `Recorded direct/admin expense "${expense.description}" on ${expense.date}`,
      expense.payee || expense.receiptRef || serial,
      formatCurrency(expenseInclVat(expense, vatRate), currency),
      serial
    );
  };

  const handleUpdateDirectExpense = (expense: DirectExpense) => {
    setProjectState((prev) => ({
      ...prev,
      directExpenses: (prev.directExpenses ?? []).map((e) => (e.id === expense.id ? expense : e)),
    }));
    appendLog(
      'petty_cash',
      `تعديل مصروف مباشر / إداري "${expense.description}"`,
      `Edited direct/admin expense "${expense.description}"`,
      expense.payee || expense.serialNo,
      formatCurrency(expenseInclVat(expense, vatRate), currency)
    );
  };

  const handleDeleteDirectExpense = (id: string) => {
    const target = (projectState.directExpenses ?? []).find((e) => e.id === id);
    if (!target) return;
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      directExpenses: (prev.directExpenses ?? []).filter((e) => e.id !== id),
    }));
    appendLog(
      'petty_cash',
      `حذف مصروف مباشر / إداري "${target.description}"`,
      `Deleted direct/admin expense "${target.description}"`,
      target.payee || target.serialNo,
      formatCurrency(expenseInclVat(target, vatRate), currency)
    );
    deletedToast(L('تم حذف المصروف المباشر.', 'Direct expense deleted.'), restore);
  };

  const handleAddVatRemittance = (remittance: Omit<VatRemittance, 'id'>) => {
    const created: VatRemittance = {
      ...remittance,
      id: `vat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    setProjectState((prev) => ({
      ...prev,
      vatRemittances: [...(prev.vatRemittances ?? []), created],
    }));
    appendLog(
      'payment',
      `تسجيل توريد ضريبة القيمة المضافة للهيئة للفترة ${created.period} بقيمة ${formatCurrency(created.amount, currency)}`,
      `Recorded ZATCA VAT remittance for ${created.period} of ${formatCurrency(created.amount, currency)}`,
      created.reference || created.period,
      formatCurrency(created.amount, currency)
    );
  };

  const handleDeleteVatRemittance = (id: string) => {
    const target = (projectState.vatRemittances ?? []).find((r) => r.id === id);
    if (!target) return;
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      vatRemittances: (prev.vatRemittances ?? []).filter((r) => r.id !== id),
    }));
    appendLog(
      'payment',
      `حذف سداد ضريبة للفترة ${target.period}`,
      `Deleted VAT remittance for ${target.period}`,
      target.reference || target.period,
      formatCurrency(target.amount, currency)
    );
    deletedToast(L('تم حذف سداد الضريبة.', 'VAT payment deleted.'), restore);
  };

  const handleSaveVariationOrder = (vo: VariationOrder) => {
    setProjectState((prev) => {
      const list = prev.variationOrders ?? [];
      const exists = list.some((x) => x.id === vo.id);
      return {
        ...prev,
        variationOrders: exists ? list.map((x) => (x.id === vo.id ? vo : x)) : [vo, ...list],
      };
    });
    appendLog(
      'boq',
      `حفظ أمر التغيير ${vo.voNo}: ${vo.title}`,
      `Saved variation order ${vo.voNo}: ${vo.title}`,
      vo.voNo,
      formatCurrency(vo.amountExclVat, currency)
    );
  };

  const handleDeleteVariationOrder = (id: string) => {
    const target = (projectState.variationOrders ?? []).find((x) => x.id === id);
    if (!target || target.appliedToBoq) return;
    const restore = captureUndo();
    setProjectState((prev) => ({
      ...prev,
      variationOrders: (prev.variationOrders ?? []).filter((x) => x.id !== id),
    }));
    appendLog(
      'boq',
      `حذف أمر التغيير ${target.voNo}`,
      `Deleted variation order ${target.voNo}`,
      target.voNo,
      formatCurrency(target.amountExclVat, currency)
    );
    deletedToast(L('تم حذف أمر التغيير.', 'Variation order deleted.'), restore);
  };

  const handleApplyVariationOrder = (id: string) => {
    const vo = (projectState.variationOrders ?? []).find((x) => x.id === id);
    if (!vo || vo.appliedToBoq) return;
    setProjectState((prev) => {
      const nextBoq =
        vo.boqItemId && vo.deltaQty
          ? prev.boqItems.map((b) =>
              b.id === vo.boqItemId
                ? { ...b, contractQty: round2(Math.max(0, b.contractQty + (vo.deltaQty ?? 0))) }
                : b
            )
          : prev.boqItems;
      const nextState: ProjectState = {
        ...prev,
        boqItems: nextBoq,
        variationOrders: (prev.variationOrders ?? []).map((x) =>
          x.id === id ? { ...x, status: 'approved', appliedToBoq: true } : x
        ),
      };
      return syncAutoLaborRates(nextState);
    });
    appendLog(
      'boq',
      `اعتماد وتطبيق أمر التغيير ${vo.voNo} على جدول الكميات (${formatCurrency(vo.amountExclVat, currency)} قبل الضريبة)`,
      `Approved and applied variation order ${vo.voNo} to BOQ (${formatCurrency(vo.amountExclVat, currency)} excl. VAT)`,
      vo.voNo,
      formatCurrency(vo.amountExclVat, currency)
    );
  };

  const handleAddExpense = (expense: PettyCashExpense) => {
    const cust = projectState.pettyCashCustodies.find((c) => c.id === expense.custodyId);
    const existingTxnRefs = [
      ...projectState.pettyCashCustodies.map((c) => c.serialNo),
      ...projectState.pettyCashExpenses.map((e) => e.serialNo),
      ...(activeProject.auditLogs ?? []).map((a) => a.serialNo),
    ];
    const txnSerial = expense.serialNo || generateSerial('internal', existingTxnRefs, expense.date);
    const stampedExpense: PettyCashExpense = { ...expense, serialNo: txnSerial };
    setProjectState((prev) => ({ ...prev, pettyCashExpenses: [stampedExpense, ...prev.pettyCashExpenses] }));
    appendLog(
      'petty_cash',
      `تسجيل مصروف نثري "${expense.description}" على العهدة ${cust?.custodyRef ?? ''} بتاريخ ${expense.date}`,
      `Recorded petty cash expense "${expense.description}" under ${cust?.custodyRef ?? ''} on ${expense.date}`,
      cust?.custodyRef,
      formatCurrency(expenseInclVat(expense, vatRate), currency),
      txnSerial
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

  // ---------------- Supervisors (Multi-Supervisor + Leave + Clearance) ----------------
  const handleSaveSupervisor = (sup: SiteSupervisor) => {
    const trimmed = sup.name.trim();
    if (!trimmed) return;
    setProjectState((prev) => {
      const existingList = prev.supervisors ?? [];
      const exists = existingList.some(
        (s) => s.id === sup.id || s.name.trim() === trimmed
      );
      const nextSupervisors = exists
        ? existingList.map((s) =>
            s.id === sup.id || s.name.trim() === trimmed ? { ...s, ...sup, name: trimmed } : s
          )
        : [{ ...sup, name: trimmed }, ...existingList];

      // If project has no primary siteSupervisor yet and this one is active, assign automatically
      const nextPrimary =
        !prev.projectInfo.siteSupervisor.trim() && sup.status === 'active'
          ? trimmed
          : prev.projectInfo.siteSupervisor;

      return {
        ...prev,
        projectInfo: { ...prev.projectInfo, siteSupervisor: nextPrimary },
        supervisors: nextSupervisors,
      };
    });
    const statusLabelAr =
      sup.status === 'active' ? 'نشط' : sup.status === 'on_leave' ? 'في إجازة' : 'تمت التصفية';
    appendLog(
      'petty_cash',
      `تحديث بيانات المشرف "${trimmed}" (${statusLabelAr})`,
      `Updated supervisor "${trimmed}" (${sup.status})`,
      trimmed
    );
  };

  const handleClearSupervisor = (payload: SupervisorClearancePayload) => {
    const { supervisor, clearanceType, transferToSupervisorName, clearanceDate, notes } = payload;
    const supName = supervisor.name.trim();
    const restore = captureUndo();

    const affectedCustodies = projectState.pettyCashCustodies.filter(
      (c) =>
        c.supervisorName.trim() === supName &&
        (c.status === 'Active' ||
          (clearanceType !== 'preliminary' && c.status === 'Carried Forward'))
    );

    let totalBalance = 0;
    const updatedCustodies = projectState.pettyCashCustodies.map((c) => {
      if (c.supervisorName.trim() !== supName) return c;
      if (c.status !== 'Active' && !(clearanceType !== 'preliminary' && c.status === 'Carried Forward')) {
        return c;
      }
      const spent = round2(
        projectState.pettyCashExpenses
          .filter((e) => e.custodyId === c.id)
          .reduce((s, e) => s + expenseInclVat(e, vatRate), 0)
      );
      const remaining = round2(Math.max(0, c.issuedAmountInclVat - spent));
      const reimbursed = round2(Math.max(0, spent - c.issuedAmountInclVat));
      totalBalance = round2(totalBalance + remaining);

      if (clearanceType === 'preliminary') {
        return {
          ...c,
          status: remaining > 0.005 ? ('Carried Forward' as const) : ('Settled' as const),
          settledAmountInclVat: spent,
          carriedForwardAmountInclVat: remaining > 0.005 ? remaining : 0,
          settlementDate: clearanceDate,
          notes: [
            c.notes,
            remaining > 0.005
              ? L(
                  `تصفية مبدئية — متبقي بذمة المشرف (${formatCurrency(remaining, currency)}) بدون إخلاء طرف`,
                  `Preliminary audit — balance (${formatCurrency(remaining, currency)}) remains owed by supervisor`
                )
              : L('تصفية مبدئية (رصيد صفر)', 'Preliminary audit (zero balance)'),
          ]
            .filter(Boolean)
            .join(' — '),
        };
      }

      return {
        ...c,
        status: 'Settled' as const,
        settledAmountInclVat: spent,
        carriedForwardAmountInclVat: 0,
        returnedAmountInclVat: clearanceType === 'final_return' ? remaining : 0,
        reimbursedAmountInclVat: reimbursed > 0 ? reimbursed : undefined,
        settlementDate: clearanceDate,
        notes: [
          c.notes,
          clearanceType === 'final_transfer' && transferToSupervisorName
            ? L(
                `تصفية نهائية وإخلاء طرف — تسليم المتبقي (${formatCurrency(remaining, currency)}) إلى ${transferToSupervisorName}`,
                `Final clearance — handed over (${formatCurrency(remaining, currency)}) to ${transferToSupervisorName}`
              )
            : L(
                `تصفية نهائية وإخلاء طرف — توريد المتبقي (${formatCurrency(remaining, currency)}) للخزينة`,
                `Final clearance — returned (${formatCurrency(remaining, currency)}) to treasury`
              ),
        ]
          .filter(Boolean)
          .join(' — '),
      };
    });

    const effectiveAmount =
      totalBalance > 0.005
        ? totalBalance
        : round2(supervisor.outstandingDebtInclVat ?? 0);

    const isPreliminary = clearanceType === 'preliminary' && effectiveAmount > 0.005;

    const transferTxnSerial = generateSerial(
      'internal',
      [
        ...projectState.pettyCashCustodies.map((c) => c.serialNo || c.custodyRef),
        ...(activeProject.auditLogs ?? []).map((a) => a.serialNo),
      ],
      clearanceDate
    );
    const transferCustody: PettyCashCustody | null =
      !isPreliminary &&
      clearanceType === 'final_transfer' &&
      transferToSupervisorName &&
      effectiveAmount > 0.005
        ? {
            id: `cust-xfer-${Date.now()}`,
            isHandover: true,
            serialNo: transferTxnSerial,
            custodyRef: transferTxnSerial,
            date: clearanceDate,
            supervisorName: transferToSupervisorName.trim(),
            issuedAmountInclVat: effectiveAmount,
            status: 'Active',
            settledAmountInclVat: 0,
            carriedForwardAmountInclVat: 0,
            notes: L(
              `رصيد مُسلَّم من التصفية النهائية للمشرف ${supName}${notes ? ` — ${notes}` : ''}`,
              `Balance handed over from final clearance of ${supName}${notes ? ` — ${notes}` : ''}`
            ),
          }
        : null;

    const updatedSup: SiteSupervisor = isPreliminary
      ? {
          ...supervisor,
          name: supName,
          status: 'preliminary_cleared',
          clearanceStage: 'preliminary',
          clearanceDate,
          outstandingDebtInclVat: effectiveAmount,
          notes: notes || supervisor.notes,
        }
      : {
          ...supervisor,
          name: supName,
          status: 'cleared',
          clearanceStage: 'final',
          clearanceDate: supervisor.clearanceDate || clearanceDate,
          finalClearanceDate: clearanceDate,
          outstandingDebtInclVat: 0,
          returnedAmountInclVat:
            clearanceType === 'final_return' ? effectiveAmount : supervisor.returnedAmountInclVat,
          transferredAmountInclVat:
            clearanceType === 'final_transfer'
              ? effectiveAmount
              : supervisor.transferredAmountInclVat,
          transferredToSupervisor:
            clearanceType === 'final_transfer' ? transferToSupervisorName?.trim() : undefined,
          notes: notes || supervisor.notes,
        };

    const nextCustodiesList = transferCustody
      ? [transferCustody, ...updatedCustodies]
      : updatedCustodies;

    setProjectState((prev) => {
      const existingList = prev.supervisors ?? [];
      const exists = existingList.some((s) => s.id === supervisor.id || s.name.trim() === supName);
      const nextSupervisors = exists
        ? existingList.map((s) =>
            s.id === supervisor.id || s.name.trim() === supName ? updatedSup : s
          )
        : [updatedSup, ...existingList];

      const fallbackActive =
        transferToSupervisorName?.trim() ||
        nextSupervisors.find((s) => s.status === 'active')?.name ||
        '';

      return {
        ...prev,
        projectInfo: {
          ...prev.projectInfo,
          siteSupervisor:
            prev.projectInfo.siteSupervisor.trim() === supName
              ? fallbackActive
              : prev.projectInfo.siteSupervisor,
        },
        supervisors: nextSupervisors,
        pettyCashCustodies: nextCustodiesList,
      };
    });

    // Immediately archive the Preliminary or Final Supervisor Clearance Certificate into Reports
    const clearanceRef = generateSerial(
      'internal',
      [
        ...generatedReports.map((r) => r.refNumber),
        transferTxnSerial,
        ...(activeProject.auditLogs ?? []).map((a) => a.serialNo),
      ],
      clearanceDate
    );
    const snapshotStateForDoc: ProjectState = {
      ...projectState,
      pettyCashCustodies: nextCustodiesList,
    };
    const clearanceDoc = buildSupervisorClearanceDocument(
      snapshotStateForDoc,
      lang,
      updatedSup,
      clearanceRef,
      {
        id: isPreliminary
          ? `doc-clr-prelim-${updatedSup.id}`
          : `doc-clr-final-${updatedSup.id}`,
        clearanceStage: isPreliminary ? 'preliminary' : 'final',
        outstandingDebtInclVat: isPreliminary ? effectiveAmount : 0,
        transferToSupervisorName:
          !isPreliminary && clearanceType === 'final_transfer'
            ? transferToSupervisorName
            : undefined,
        clearanceDate,
        settledAmountInclVat: isPreliminary ? 0 : effectiveAmount,
        notes,
      }
    );
    setGeneratedReports((prev) => [
      clearanceDoc,
      ...prev.filter((r) => r.id !== clearanceDoc.id),
    ]);

    appendLog(
      'petty_cash',
      isPreliminary
        ? `إصدار محضر تصفية مبدئي للمشرف "${supName}" (${affectedCustodies.length} عهدة) — متبقي في ذمته ${formatCurrency(effectiveAmount, currency)} (بدون إخلاء طرف)`
        : clearanceType === 'final_transfer' && transferToSupervisorName
        ? `تصفية نهائية وإخلاء طرف للمشرف "${supName}" بعد تسليم المتبقي (${formatCurrency(effectiveAmount, currency)}) إلى "${transferToSupervisorName}"`
        : `تصفية نهائية وإخلاء طرف للمشرف "${supName}" بعد توريد المتبقي (${formatCurrency(effectiveAmount, currency)}) للخزينة وتصفير الذمة`,
      isPreliminary
        ? `Issued preliminary custody statement for "${supName}" — ${formatCurrency(effectiveAmount, currency)} remains owed (no release)`
        : clearanceType === 'final_transfer' && transferToSupervisorName
        ? `Final clearance & release for "${supName}" after handing over ${formatCurrency(effectiveAmount, currency)} to "${transferToSupervisorName}"`
        : `Final clearance & release for "${supName}" after returning ${formatCurrency(effectiveAmount, currency)} to treasury`,
      supName,
      formatCurrency(effectiveAmount, currency),
      clearanceRef
    );
    toast(
      isPreliminary
        ? L(
            `تم إصدار محضر تصفية مبدئي وإثبات ذمة (${formatCurrency(effectiveAmount, currency)}) على ${supName} وحفظه بالتقارير.`,
            `Preliminary liability statement (${formatCurrency(effectiveAmount, currency)}) archived in Reports for ${supName}.`
          )
        : L(
            `تم إصدار محضر التصفية النهائي وإخلاء طرف ${supName} وحفظه بالتقارير.`,
            `Final Clearance & Release Certificate archived in Reports for ${supName}.`
          ),
      { actionLabel: L('تراجع', 'Undo'), onAction: restore }
    );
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
    toast(L('تمت الاستعادة، والوضع السابق محفوظ في اللقطات.', 'Restored; the previous state is kept in snapshots.'));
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

  /**
   * Deletes every project and its history; keeps the company profile.
   * Step 1: "Delete all data?"  Step 2: "Make a backup first?" (yes / no / cancel).
   */
  const handleWipeAll = async () => {
    const partnerCount = ws.partners.length;
    const ok = await confirm({
      title: L('هل تريد حذف جميع البيانات؟', 'Delete all data?'),
      message: (
        <div className="space-y-2">
          <p>{L('سيتم حذف كل ما يلي نهائياً:', 'The following will be permanently deleted:')}</p>
          <ul className="list-disc ps-5 space-y-0.5">
            <li>{L(`المشاريع (${ws.projects.length}) بكل بنودها وتوريداتها وقياساتها وعهدها`, `All ${ws.projects.length} project(s) with their items, deliveries, measurements and custodies`)}</li>
            <li>{L('الحسابات: كشوف المقاولين والموردين والمالك وكل الدفعات والتحصيلات', 'Accounts: contractor, supplier and owner statements with all payments and receipts')}</li>
            <li>{L(`دليل المقاولين والموردين (${partnerCount})`, `Partner directory (${partnerCount})`)}</li>
            <li>{L('اللقطات وسجل التعديلات وأرشيف المستندات', 'Snapshots, change log and document archive')}</li>
          </ul>
          <p className="font-semibold text-slate-800">{L('تبقى بيانات الشركة فقط.', 'Only the company profile is kept.')}</p>
          {cloudUser && (
            <p className="text-red-800 font-semibold">
              {L('أنت مسجّل في الحفظ السحابي، فستُحذف البيانات من النسخة السحابية أيضاً.', 'You are signed in to cloud sync, so the cloud copy will be deleted too.')}
            </p>
          )}
        </div>
      ),
      confirmLabel: L('نعم، احذف', 'Yes, delete'),
      cancelLabel: L('لا', 'No'),
      danger: true,
    });
    if (!ok) return;

    const backup = await choose({
      title: L('هل تريد عمل نسخة احتياطية قبل الحذف؟', 'Make a backup before deleting?'),
      message: L(
        'يمكن استعادة جميع البيانات منها لاحقاً من صفحة الإعدادات.',
        'Everything can be restored from it later in Settings.'
      ),
      confirmLabel: L('نعم، نزّل نسخة ثم احذف', 'Yes, back up then delete'),
      secondaryLabel: L('لا، احذف بدون نسخة', 'No, delete without backup'),
      cancelLabel: L('إلغاء الحذف', 'Cancel'),
    });
    if (backup === null) return;
    if (backup === 'primary') {
      try {
        downloadBlob(buildBackupBlob(ws), `mizan-backup-before-reset-${toLocalDateString(new Date())}.json`);
      } catch {
        toast(L('تعذر تنزيل النسخة الاحتياطية، لم يُحذف شيء.', 'Backup download failed; nothing was deleted.'), { type: 'error' });
        return;
      }
    }

    const previous = ws;
    const fresh = createBlankProject();
    setWs((prev) =>
      normalizeWorkspace({
        version: 2,
        projects: [fresh],
        activeId: fresh.id,
        partners: [],
        companyProfile: prev.companyProfile,
        lastBackupAt: backup === 'primary' ? new Date().toISOString() : prev.lastBackupAt,
      })
    );
    navigate('overview');
    toast(
      backup === 'primary'
        ? L('تم تنزيل النسخة الاحتياطية وحذف كل البيانات.', 'Backup downloaded and all data deleted.')
        : L('تم حذف كل البيانات.', 'All data deleted.'),
      {
        actionLabel: L('تراجع', 'Undo'),
        onAction: () => {
          setWs(() => previous);
          toast(L('تم التراجع واستعادة كل البيانات.', 'Undone — all data restored.'));
        },
        durationMs: 10000,
      }
    );
  };

  // ---------------- Backups ----------------
  const handleDownloadBackup = () => {
    const stamped: WorkspaceData = { ...ws, lastBackupAt: new Date().toISOString() };
    downloadBlob(buildBackupBlob(stamped), `mizan-backup-${toLocalDateString(new Date())}.json`);
    setWs((prev) => ({ ...prev, lastBackupAt: stamped.lastBackupAt }));
    toast(L('تم تنزيل النسخة الاحتياطية.', 'Backup downloaded.'));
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
    !cloudUser &&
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
  const [newProjMode, setNewProjMode] = useState<ProjectMode>('Supply & Install');
  const [newProjSupervisor, setNewProjSupervisor] = useState('');
  const [newProjStartDate, setNewProjStartDate] = useState(todayLocal());
  const [newProjCurrency, setNewProjCurrency] = useState('SAR');

  const openNewProjectModal = () => {
    const today = todayLocal();
    const existingProjectRefs = ws.projects.map((p) => p.state.projectInfo.quotationRef);
    const nextProjectSerial = generateSerial(
      'project',
      existingProjectRefs,
      today,
      ws.companyProfile?.companyCode
    );
    setNewProjNameAr('');
    setNewProjNameEn('');
    setNewProjRef(nextProjectSerial);
    setNewProjClient('');
    setNewProjLocation('');
    setNewProjMode('Supply & Install');
    setNewProjSupervisor('');
    setNewProjStartDate(today);
    setNewProjCurrency(projectState.projectInfo.currency || 'SAR');
    setNewProjectModalOpen(true);
    setMobileNavOpen(false);
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const nameAr = newProjNameAr.trim();
    if (!nameAr) return;
    const newId = `proj-${Date.now()}`;
    const trimmedSup = newProjSupervisor.trim();
    const fallbackSerial = generateSerial(
      'project',
      ws.projects.map((p) => p.state.projectInfo.quotationRef),
      newProjStartDate || todayLocal(),
      ws.companyProfile?.companyCode
    );
    const freshState: ProjectState = {
      projectInfo: {
        quotationRef: newProjRef.trim() || fallbackSerial,
        projectNameAr: nameAr,
        projectNameEn: newProjNameEn.trim() || nameAr,
        clientName: newProjClient.trim(),
        location: newProjLocation.trim(),
        projectMode: newProjMode,
        currency: newProjCurrency.trim() || 'SAR',
        vatRate: 0.15,
        siteSupervisor: trimmedSup,
        startDate: newProjStartDate,
        companyNameAr: ws.companyProfile?.tradeNameAr || undefined,
        companyNameEn: ws.companyProfile?.tradeNameEn || undefined,
        budgetPolicy: {
          ...DEFAULT_BUDGET_POLICY,
          materialsCapPct: newProjMode === 'Labor Only' ? 0 : DEFAULT_BUDGET_POLICY.materialsCapPct,
          laborCapPct: newProjMode === 'Labor Only' ? 60 : DEFAULT_BUDGET_POLICY.laborCapPct,
        },
      },
      boqItems: [],
      materialRecipes: [],
      supplyDeliveries: [],
      equipmentRentals: [],
      progressMeasurements: [],
      pettyCashCustodies: [],
      pettyCashExpenses: [],
      supervisors: trimmedSup
        ? [
            {
              id: `supv-${Date.now()}`,
              name: trimmedSup,
              status: 'active',
              joinedDate: newProjStartDate || todayLocal(),
            },
          ]
        : [],
      subcontractorPayments: [],
      projectPartnerNames: { subcontractors: [], suppliers: [] },
    };
    const proj: WorkspaceProject = {
      id: newId,
      state: freshState,
      snapshots: [],
      auditLogs: createDefaultLog(freshState),
      updatedAt: new Date().toISOString(),
    };
    // The first real project replaces the blank starter project
    setWs((prev) => ({
      ...prev,
      projects: [...prev.projects.filter((p) => !isUntouchedPlaceholder(p)), proj],
      activeId: newId,
    }));
    setNewProjectModalOpen(false);
    navigate('boq');
    toast(t(lang, 'projectCreatedToast'));
  };

  // Built-in demo project: added beside the user's projects, never over them
  const handleOpenDemoProject = async (key: DemoKey, reset = false) => {
    const demoId = DEMOS[key].id;
    const existing = ws.projects.find((p) => p.id === demoId);
    if (existing && !reset) {
      setWs((prev) => ({ ...prev, activeId: existing.id }));
      navigate('overview');
      return;
    }
    if (existing && reset) {
      const ok = await confirm({
        title: L('إعادة المشروع التجريبي لحالته الأصلية؟', 'Reset the demo project?'),
        message: L('تُستبدل كل التعديلات التي أجريتها على المشروع التجريبي فقط. مشاريعك الأخرى لا تتأثر.', 'Only changes made to the demo project are replaced. Your other projects are untouched.'),
        confirmLabel: L('إعادة', 'Reset'),
      });
      if (!ok) return;
    }
    try {
      const { project, partners } = await loadDemoProject(key);
      setWs((prev) => ({
        ...prev,
        partners: mergePartnerDirectories(prev.partners, partners),
        projects: existing
          ? prev.projects.map((p) => (p.id === demoId ? project : p))
          : [...prev.projects.filter((p) => !isUntouchedPlaceholder(p)), project],
        activeId: project.id,
      }));
      navigate('overview');
      toast(existing ? L('أُعيد المشروع التجريبي لحالته الأصلية.', 'Demo project reset.') : L('أُضيف المشروع التجريبي.', 'Demo project added.'));
    } catch {
      toast(L('تعذّر تحميل المشروع التجريبي.', 'Could not load the demo project.'), { type: 'error' });
    }
  };

  const handleOpenAllQaDemos = useCallback(async () => {
    try {
      const loaded = await Promise.all(QA_DEMO_KEYS.map((k) => loadDemoProject(k)));
      setWs((prev) => {
        const existingIds = new Set(prev.projects.map((p) => p.id));
        const toAdd = loaded.filter((item) => !existingIds.has(item.project.id));
        let partners = prev.partners;
        for (const item of loaded) {
          partners = mergePartnerDirectories(partners, item.partners);
        }
        const cleaned = prev.projects.filter((p) => !isUntouchedPlaceholder(p));
        const nextProjects = [...cleaned, ...toAdd.map((item) => item.project)];
        return {
          ...prev,
          partners,
          projects: nextProjects,
          activeId: loaded[0].project.id,
        };
      });
      navigate('overview');
      toast(L('تمت إضافة مشاريع التجربة الـ 5 إلى قائمة المشاريع بنجاح.', 'All 5 QA demo projects are ready in your project switcher.'));
    } catch {
      toast(L('تعذّر تحميل المشاريع التجريبية.', 'Could not load the QA demo projects.'), { type: 'error' });
    }
  }, [L, navigate, setWs, toast]);

  // One-time non-destructive seeding of the 5 QA managed projects so the user can inspect them immediately
  useEffect(() => {
    const SEED_KEY = 'arkan_qa5_seeded_v1';
    try {
      if (localStorage.getItem(SEED_KEY) === '1') return;
      localStorage.setItem(SEED_KEY, '1');
    } catch {
      return;
    }
    let cancelled = false;
    Promise.all(QA_DEMO_KEYS.map((k) => loadDemoProject(k)))
      .then((loaded) => {
        if (cancelled) return;
        setWs((prev) => {
          const existingIds = new Set(prev.projects.map((p) => p.id));
          const toAdd = loaded.filter((item) => !existingIds.has(item.project.id));
          if (toAdd.length === 0) return prev;
          let partners = prev.partners;
          for (const item of toAdd) {
            partners = mergePartnerDirectories(partners, item.partners);
          }
          const onlyPlaceholder =
            prev.projects.length === 1 && isUntouchedPlaceholder(prev.projects[0]);
          const base = onlyPlaceholder ? [] : prev.projects;
          const nextProjects = [...base, ...toAdd.map((item) => item.project)];
          return {
            ...prev,
            partners,
            projects: nextProjects,
            activeId: onlyPlaceholder ? loaded[0].project.id : prev.activeId,
          };
        });
      })
      .catch(() => {
        try {
          localStorage.removeItem(SEED_KEY);
        } catch {
          // ignore
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setWs]);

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
    if (target.intent === 'open_budget') {
      setBudgetPolicyOpen(true);
      return;
    }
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
    { id: 'reports', label: t(lang, 'navReports'), icon: Archive },
  ];
  const settingsLabel = t(lang, 'navAudit');
  const currentLabel =
    activeTab === 'audit' ? settingsLabel : navItems.find((n) => n.id === activeTab)?.label ?? '';
  const projectName =
    lang === 'ar' ? projectState.projectInfo.projectNameAr : projectState.projectInfo.projectNameEn;

  useEffect(() => {
    document.title = `${currentLabel} · ${projectName} | ${t(lang, 'appName')}`;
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
        <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-slate-50' : 'text-slate-400'}`} />
        <span className="truncate">{label}</span>
      </button>
    );
  };

  return (
    <BrandProvider logoDataUrl={ws.companyProfile?.logoDataUrl}>
    <WorkflowGateProvider state={projectState} lang={lang} onGoTo={handleExecuteAlertAction}>
    <div id="mizan-app-shell" className="min-h-screen flex bg-slate-50 text-slate-900">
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
            <div className="flex items-center gap-3 min-w-0">
              <SidebarLogo />
              <span className="t-brand text-[17px] leading-tight text-slate-50 truncate">{t(lang, 'appName')}</span>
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
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-teal-300 hover:text-teal-200 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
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
                  {isDemoProject(proj) && !/تجريبي|demo/i.test(lang === 'ar' ? proj.state.projectInfo.projectNameAr : proj.state.projectInfo.projectNameEn)
                    ? (lang === 'ar' ? ' (تجريبي)' : ' (demo)')
                    : ''}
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

          <div className="px-3 py-2 border-b border-slate-800/80">
            <ProjectTools
              state={projectState}
              lang={lang}
              onOpenBudget={() => setBudgetPolicyOpen(true)}
              onUpdateProjectInfo={handleUpdateProjectInfo}
              onAfterAction={() => setMobileNavOpen(false)}
            />
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => (
              <NavButton key={item.id} id={item.id} label={item.label} Icon={item.icon} />
            ))}
            <div className="my-2 border-t border-slate-800/80" />
            <NavButton id="audit" label={settingsLabel} Icon={Settings} />
          </nav>
        </div>

        <div className="p-3 border-t border-slate-800/70 space-y-2">
          {cloudUser ? (
            <div className="px-2.5 py-2 rounded-lg bg-slate-800/70 border border-slate-700/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                  {cloudSyncState === 'syncing' || cloudSyncState === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400" />
                  ) : cloudSyncState === 'error' ? (
                    <CloudOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {cloudSyncState === 'syncing' || cloudSyncState === 'loading'
                      ? L('جاري المزامنة…', 'Syncing…')
                      : cloudSyncState === 'error'
                      ? L('خطأ في المزامنة', 'Sync error')
                      : L('متزامن سحابياً', 'Cloud synced')}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={cloudAuthBusy}
                  onClick={handleCloudSignOut}
                  title={L('تسجيل الخروج', 'Sign out')}
                  className="p-1 text-slate-400 hover:text-slate-100 rounded"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-[11px] text-slate-300 truncate">
                {cloudUser.displayName || cloudUser.email}
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={cloudAuthBusy}
              onClick={handleCloudSignIn}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-teal-200 bg-teal-950/80 hover:bg-teal-900/80 border border-teal-700/60 rounded-lg transition-colors"
            >
              {cloudAuthBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              <span>{L('تفعيل الحفظ السحابي', 'Enable cloud sync')}</span>
            </button>
          )}
          <div className="px-1 text-[11px] text-slate-500 flex items-center justify-between">
            <span>{projectState.projectInfo.currency || 'SAR'}</span>
            <span>
              {cloudUser
                ? L('مزامنة متعددة الأجهزة', 'Multi-device sync')
                : L('محفوظ', 'Saved')}
            </span>
          </div>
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
              <div className="t-sub text-[17px] truncate">{currentLabel}</div>
              <div className="text-[11px] text-slate-500 truncate">{projectName}</div>
            </div>
          </div>

          <div className="flex items-center gap-4 sm:gap-6 shrink-0">
            <SaveIndicator lang={lang} status={saveStatus} onClickError={() => navigate('audit')} />
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={handleImportFileChosen} className="hidden" />
            <button
              onClick={() => fileInputRef.current?.click()}
              title={t(lang, 'importExcel')}
              aria-label={t(lang, 'importExcel')}
              className="inline-flex items-center gap-1.5 h-8 text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t(lang, 'importExcel')}</span>
            </button>
            <button
              onClick={handleExportFullExcel}
              title={t(lang, 'exportExcel')}
              aria-label={t(lang, 'exportExcel')}
              className="inline-flex items-center gap-1.5 h-8 text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t(lang, 'exportExcel')}</span>
            </button>
            <button
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1.5 h-8 text-[13px] font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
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
                    'تعذّر حفظ آخر التعديلات. نزّل نسخة احتياطية الآن قبل إغلاق الصفحة.',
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
                    ? L('لم تُنزَّل أي نسخة احتياطية بعد.', 'No backup downloaded yet. Data lives only in this browser.')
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
            <OverviewModule
              state={projectState}
              lang={lang}
              onExecuteAlertAction={handleExecuteAlertAction}
              onNavigate={(tab) => navigate(tab)}
              onCreateModuleReport={handleCreateModuleReport}
              onOpenStudio={setStudioRequest}
              onOpenBudgetPolicy={() => setBudgetPolicyOpen(true)}
              onUpdateProjectInfo={handleUpdateProjectInfo}
              onAddVatRemittance={handleAddVatRemittance}
              onDeleteVatRemittance={handleDeleteVatRemittance}
              onCreateFirstProject={isUntouchedPlaceholder(activeProject) ? openNewProjectModal : undefined}
              onOpenDemo={() => void handleOpenDemoProject('commercial20m', false)}
            />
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
              onCreateModuleReport={handleCreateModuleReport}
              onOpenBudgetPolicy={() => setBudgetPolicyOpen(true)}
              onSaveVariationOrder={handleSaveVariationOrder}
              onDeleteVariationOrder={handleDeleteVariationOrder}
              onApplyVariationOrder={handleApplyVariationOrder}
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
              onAddRental={handleAddRental}
              onUpdateRental={handleUpdateRental}
              onDeleteRental={handleDeleteRental}
              onAddRentalPayment={handleAddRentalPayment}
              onSavePartner={handleSavePartner}
              onSaveRequest={handleSaveRequest}
              onPrintRequest={handlePrintRequest}
              onIssueOrder={handleIssueOrder}
              onPrintOrder={handlePrintOrder}
              onCloseOrder={handleCloseOrder}
              onCancelOrder={handleCancelOrder}
              onDeleteRequest={handleDeleteRequest}
              onNavigate={(tab) => navigate(tab)}
              onCreateModuleReport={handleCreateModuleReport}
              onOpenStudio={setStudioRequest}
              onExportReport={() => appendLog('excel', 'تصدير تقرير المواد والمعدات', 'Exported materials & equipment report', projectState.projectInfo.quotationRef)}
              initialAction={pendingAction?.tab === 'supply' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'progress' && (
            <ProgressModule
              state={projectState}
              lang={lang}
              issuedClaimLabels={generatedReports
                .filter((r) => r.kind === 'client_claim' && r.claimMode === 'phase' && r.phaseLabel)
                .map((r) => r.phaseLabel!)}
              {...subViewProps('progress')}
              onAddMeasurement={handleAddMeasurement}
              onUpdateMeasurement={handleUpdateMeasurement}
              onDeleteMeasurement={handleDeleteMeasurement}
              onSavePartner={handleSavePartner}
              onNavigate={(tab) => navigate(tab)}
              onCreateModuleReport={handleCreateModuleReport}
              onOpenStudio={setStudioRequest}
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
              onPrintSettlement={handlePrintCustodySettlement}
              onAddExpense={handleAddExpense}
              onUpdateExpense={handleUpdateExpense}
              onDeleteExpense={handleDeleteExpense}
              onAddDirectExpense={handleAddDirectExpense}
              onUpdateDirectExpense={handleUpdateDirectExpense}
              onDeleteDirectExpense={handleDeleteDirectExpense}
              onSaveSupervisor={handleSaveSupervisor}
              onClearSupervisor={handleClearSupervisor}
              onNavigate={(tab) => navigate(tab)}
              onCreateModuleReport={handleCreateModuleReport}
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
              onAddClientReceipt={handleAddClientReceipt}
              onUpdateClientReceipt={handleUpdateClientReceipt}
              onDeleteClientReceipt={handleDeleteClientReceipt}
              onSavePartner={handleSavePartner}
              onNavigate={(tab) => navigate(tab)}
              onCreateModuleReport={handleCreateModuleReport}
              onOpenStudio={setStudioRequest}
              initialAction={pendingAction?.tab === 'accounts' ? pendingAction : null}
              onConsumeAction={() => setPendingAction(null)}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsModule
              state={projectState}
              lang={lang}
              generatedReports={generatedReports}
              onSaveReport={handleSaveReport}
              onDeleteReport={handleDeleteReport}
              onOpenStudio={setStudioRequest}
              onPrintDocument={handlePrintDocument}
              onNavigate={(tab) => navigate(tab)}
              onExportReportLogged={(reportNumber) =>
                appendLog(
                  'excel',
                  `تصدير التقرير المخصص رقم ${reportNumber}`,
                  `Exported custom Report ${reportNumber}`,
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
              companyProfile={ws.companyProfile}
              onSaveCompanyProfile={handleSaveCompanyProfile}
              onOpenSaveSnapshot={openSaveSnapshotModal}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onClearAuditLog={() => setAuditLogs(() => [])}
              onWipeAll={handleWipeAll}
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
              demos={DEMO_KEYS.map((key) => ({
                key,
                title: lang === 'ar' ? DEMOS[key].titleAr : DEMOS[key].titleEn,
                description: lang === 'ar' ? DEMOS[key].descriptionAr : DEMOS[key].descriptionEn,
                exists: ws.projects.some((p) => p.id === DEMOS[key].id),
              }))}
              onOpenDemo={(key) => void handleOpenDemoProject(key as DemoKey, false)}
              onResetDemo={(key) => void handleOpenDemoProject(key as DemoKey, true)}
              onOpenAllQaDemos={
                QA_DEMO_KEYS.some((k) => !ws.projects.some((p) => p.id === DEMOS[k].id))
                  ? () => void handleOpenAllQaDemos()
                  : undefined
              }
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
                  'تُحفظ نسخة تلقائية من الوضع الحالي في اللقطات قبل الاستبدال، ويمكن الرجوع إليها.',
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

      {/* Percentage-based Budget Guardrails & Petty Cash Cap Drawer */}
      <BudgetPolicyModal
        open={budgetPolicyOpen}
        state={projectState}
        lang={lang}
        onClose={() => setBudgetPolicyOpen(false)}
        onSavePolicy={handleSaveBudgetPolicy}
      />

      {/* Executive Document Studio Modal (Official Letters & Reports) */}
      <DocumentStudioModal
        request={studioRequest}
        state={projectState}
        lang={lang}
        existingReports={generatedReports}
        onClose={() => setStudioRequest(null)}
        onSaveToArchive={handleSaveReport}
        onPrintDocument={handlePrintDocument}
        onUpdateCompanyName={handleUpdateCompanyName}
        onSaveCompanyProfile={handleSaveCompanyProfile}
        onNavigate={(tab) => navigate(tab)}
      />
    </div>

    {/* Standalone A4 Print/PDF Portal (visible only during document print) */}
    <div className="luxury-print-root" aria-hidden={!printingDoc}>
      {printingDoc && <LuxuryDocumentSheet doc={printingDoc} />}
    </div>
    </WorkflowGateProvider>
    </BrandProvider>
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

/** The company logo on a light tile, so any uploaded logo stays visible on the dark sidebar. */
function SidebarLogo() {
  const { markUrl } = useBrand();
  return (
    <div className="w-10 h-10 rounded-lg bg-white flex items-center justify-center p-1 shrink-0">
      <img src={markUrl} alt="" className="max-w-full max-h-full object-contain" />
    </div>
  );
}
