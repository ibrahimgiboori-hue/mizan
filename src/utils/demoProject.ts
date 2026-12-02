import { PartnerProfile, ProjectState, ReportDocumentData, WorkspaceProject } from '../types';

/** Built-in demo projects keep fixed ids, so each can be found, reopened or reset. */
export const DEMO_PROJECT_ID = 'demo-ufuq-hq-2026';
export const SIMPLE_DEMO_PROJECT_ID = 'demo-rayyan-2026';

export type DemoKey = 'simple' | 'office';

interface DemoFile {
  state: ProjectState;
  generatedReports: ReportDocumentData[];
  partners: PartnerProfile[];
}

interface DemoDefinition {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  load: () => Promise<DemoFile>;
}

export const DEMOS: Record<DemoKey, DemoDefinition> = {
  /**
   * Al Rayyan residential compound, 5M SAR: blockwork and plaster with materials, plumbing
   * labor only, one supplier, three subcontractors, Jan – Sep 2026, then closed.
   */
  simple: {
    id: SIMPLE_DEMO_PROJECT_ID,
    titleAr: 'مجمع الريان السكني',
    titleEn: 'Al Rayyan residential compound',
    descriptionAr: '5 ملايين ريال: بلك ولياسة بالمواد، وسباكة مصنعية فقط. مورد واحد وثلاثة مقاولين، يناير – سبتمبر 2026.',
    descriptionEn: '5M SAR: blockwork and plaster with materials, plumbing labor only. One supplier, three subcontractors, Jan – Sep 2026.',
    load: async () => (await import('../data/demo-simple.json')).default as unknown as DemoFile,
  },
  /**
   * A full year on a 10M SAR office building (Jan – Dec 2026): owner certificates and receipts,
   * advance and retention, suppliers, subcontractors, equipment, petty cash, a variation order,
   * price rises and a late owner payment.
   */
  office: {
    id: DEMO_PROJECT_ID,
    titleAr: 'مبنى إداري — شركة الأفق القابضة',
    titleEn: 'Al Ufuq HQ office building',
    descriptionAr: '10 ملايين ريال بكامل العمليات: دفعة مقدمة ومحتجزات، معدات وعُهد، أمر تغيير. يناير – ديسمبر 2026.',
    descriptionEn: '10M SAR with every operation: advance and retention, equipment and petty cash, a variation order. Jan – Dec 2026.',
    load: async () => (await import('../data/demo-project.json')).default as unknown as DemoFile,
  },
};

export const DEMO_KEYS: DemoKey[] = ['simple', 'office'];

export const isDemoProject = (p: Pick<WorkspaceProject, 'id'>): boolean =>
  DEMO_KEYS.some((key) => DEMOS[key].id === p.id);

/** Loads one built-in demo on demand (each is its own lazy chunk). */
export async function loadDemoProject(key: DemoKey = 'office'): Promise<{ project: WorkspaceProject; partners: PartnerProfile[] }> {
  const demo = DEMOS[key];
  const data = await demo.load();
  const state: ProjectState = JSON.parse(JSON.stringify(data.state));
  const project: WorkspaceProject = {
    id: demo.id,
    state,
    snapshots: [],
    auditLogs: [
      {
        id: `log-demo-${Date.now()}`,
        timestamp: new Date().toISOString(),
        category: 'project',
        summaryAr: `تحميل المشروع التجريبي (${demo.titleAr})`,
        summaryEn: `Loaded the demo project (${demo.titleEn})`,
        entityRef: state.projectInfo.quotationRef,
      },
    ],
    generatedReports: JSON.parse(JSON.stringify(data.generatedReports ?? [])),
    updatedAt: new Date().toISOString(),
  };
  return { project, partners: data.partners ?? [] };
}
