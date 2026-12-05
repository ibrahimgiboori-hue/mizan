import { PartnerProfile, ProjectState, ReportDocumentData, WorkspaceProject } from '../types';

/** Built-in demo projects keep fixed ids, so each can be found, reopened or reset. */
export const QA1_DEMO_ID = 'demo-qa-1-yasmin-villa-2026';
export const QA2_DEMO_ID = 'demo-qa-2-rawdah-labor-2026';
export const QA3_DEMO_ID = 'demo-qa-3-dammam-warehouse-2026';
export const QA4_DEMO_ID = 'demo-qa-4-khobar-clinic-2026';
export const QA5_DEMO_ID = 'demo-qa-5-arkan-cafe-2026';
export const COMMERCIAL_20M_DEMO_ID = 'demo-nakheel-20m-2026';
export const DEMO_PROJECT_ID = 'demo-ufuq-hq-2026';
export const SIMPLE_DEMO_PROJECT_ID = 'demo-rayyan-2026';

export type DemoKey =
  | 'qa1'
  | 'qa2'
  | 'qa3'
  | 'qa4'
  | 'qa5'
  | 'commercial20m'
  | 'simple'
  | 'office';

export const QA_DEMO_KEYS: DemoKey[] = ['qa1', 'qa2', 'qa3', 'qa4', 'qa5'];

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
  qa1: {
    id: QA1_DEMO_ID,
    titleAr: 'تجربة 1: ترميم وتأهيل فيلا الياسمين — الرياض (600 ألف)',
    titleEn: 'QA 1: Al Yasmin Villa Renovation — Riyadh (600K)',
    descriptionAr: '600 ألف قبل الضريبة (690 ألف شامل): توريد وتركيب متكامل، موردان ومقاولان، عهدة مصفّاة، رواتب ومصاريف حكومية، وضريبة مسددة بالكامل (يناير – أبريل 2026).',
    descriptionEn: '600K SAR excl. VAT (690K incl.): clean supply & install with 2 suppliers, 2 subcontractors, settled custody, salaries, gov fees, and settled VAT (Jan – Apr 2026).',
    load: async () => (await import('../data/demo-qa-1.json')).default as unknown as DemoFile,
  },
  qa2: {
    id: QA2_DEMO_ID,
    titleAr: 'تجربة 2: أعمال مصنعية عمارة الروضة — جدة (450 ألف)',
    titleEn: 'QA 2: Al Rawdah Building Labor Works — Jeddah (450K)',
    descriptionAr: '450 ألف قبل الضريبة (517.5 ألف شامل): مشروع مصنعية فقط مع دفعة مقدمة 15% ومحتجز ضمان 5% مُفرج عنه، 3 مستخلصات، ومصاريف إشراف وإغلاق كامل (فبراير – يونيو 2026).',
    descriptionEn: '450K SAR excl. VAT (517.5K incl.): labor-only project with 15% advance payment, 5% released retention, 3 certificates, and clean close (Feb – Jun 2026).',
    load: async () => (await import('../data/demo-qa-2.json')).default as unknown as DemoFile,
  },
  qa3: {
    id: QA3_DEMO_ID,
    titleAr: 'تجربة 3: تجهيز مستودع لوجستي — الدمام (920 ألف)',
    titleEn: 'QA 3: Logistics Warehouse Fit-Out — Dammam (920K)',
    descriptionAr: '920 ألف قبل الضريبة (1.058 مليون شامل): أمر تغيير VO-01، توريد مرفوض ومستبدل، مورد ومؤجر معدات مزدوج، وترحيل رصيد ضريبة دائن من الربع الأول للثاني (مارس – سبتمبر 2026).',
    descriptionEn: '920K SAR excl. VAT (1.058M incl.): variation order VO-01, rejected & replaced delivery, dual supplier/lessor, and Q1→Q2 VAT credit carry-forward (Mar – Sep 2026).',
    load: async () => (await import('../data/demo-qa-3.json')).default as unknown as DemoFile,
  },
  qa4: {
    id: QA4_DEMO_ID,
    titleAr: 'تجربة 4: تجهيز عيادة طبية تخصصية — الخبر (780 ألف)',
    titleEn: 'QA 4: Specialty Medical Clinic Fit-Out — Khobar (780K)',
    descriptionAr: '780 ألف قبل الضريبة (897 ألف شامل): تقسيم مقاولين على نفس البند، تسليم عهدة وإخلاء طرف لمشرف بديل، إيجار مكتب بضريبة، وإغلاق كامل (أبريل – أكتوبر 2026).',
    descriptionEn: '780K SAR excl. VAT (897K incl.): split subcontractors on one BOQ item, supervisor handover & clearance, VAT office rent, and clean close (Apr – Oct 2026).',
    load: async () => (await import('../data/demo-qa-4.json')).default as unknown as DemoFile,
  },
  qa5: {
    id: QA5_DEMO_ID,
    titleAr: 'تجربة 5: إنشاء وتجهيز مقهى ومخبز أركان — الرياض (850 ألف)',
    titleEn: 'QA 5: Arkan Café & Bakery Fit-Out — Riyadh (850K)',
    descriptionAr: '850 ألف قبل الضريبة (977.5 ألف شامل): اختبار قبول كامل يشمل أمر تغيير، دفعة مقدمة 10% وضمان 5%، معدة مؤجرة، عهدة، رواتب، وإغلاق ينتهي بتاريخ اليوم (مايو – ديسمبر 2026).',
    descriptionEn: '850K SAR excl. VAT (977.5K incl.): golden full-cycle acceptance with VO, 10% advance & 5% retention, rental, custody, salaries, closed today (May – Dec 2026).',
    load: async () => (await import('../data/demo-qa-5.json')).default as unknown as DemoFile,
  },
  commercial20m: {
    id: COMMERCIAL_20M_DEMO_ID,
    titleAr: 'مجمع النخيل التجاري والإداري — الرياض (20 مليون)',
    titleEn: 'Al Nakheel Commercial & Office Complex — Riyadh (20M)',
    descriptionAr: '20 مليون ريال قبل الضريبة (23 مليون شامل): مشروع مكتمل ومُغلق بالكامل (يناير – ديسمبر 2026) يشمل أمر تغيير، رواتب ومصاريف إدارية، سداد ضريبة ربع سنوي، وعُهد ومعدات وموردين.',
    descriptionEn: '20M SAR excl. VAT (23M incl.): fully completed & closed (Jan – Dec 2026) with variation order, admin/salary overhead, quarterly ZATCA VAT remittances, rentals, and settled custodies.',
    load: async () => (await import('../data/demo-commercial-20m.json')).default as unknown as DemoFile,
  },
  simple: {
    id: SIMPLE_DEMO_PROJECT_ID,
    titleAr: 'مجمع الريان السكني',
    titleEn: 'Al Rayyan residential compound',
    descriptionAr: '5 ملايين ريال: بلك ولياسة بالمواد، وسباكة مصنعية فقط. مورد واحد وثلاثة مقاولين، يناير – سبتمبر 2026.',
    descriptionEn: '5M SAR: blockwork and plaster with materials, plumbing labor only. One supplier, three subcontractors, Jan – Sep 2026.',
    load: async () => (await import('../data/demo-simple.json')).default as unknown as DemoFile,
  },
  office: {
    id: DEMO_PROJECT_ID,
    titleAr: 'مبنى إداري — شركة الأفق القابضة',
    titleEn: 'Al Ufuq HQ office building',
    descriptionAr: '10 ملايين ريال بكامل العمليات: دفعة مقدمة ومحتجزات، معدات وعُهد، أمر تغيير. يناير – ديسمبر 2026.',
    descriptionEn: '10M SAR with every operation: advance and retention, equipment and petty cash, a variation order. Jan – Dec 2026.',
    load: async () => (await import('../data/demo-project.json')).default as unknown as DemoFile,
  },
};

export const DEMO_KEYS: DemoKey[] = [
  'qa1',
  'qa2',
  'qa3',
  'qa4',
  'qa5',
  'commercial20m',
  'office',
  'simple',
];

export const isDemoProject = (p: Pick<WorkspaceProject, 'id'>): boolean =>
  DEMO_KEYS.some((key) => DEMOS[key].id === p.id);

/** Loads one built-in demo on demand (each is its own lazy chunk). */
export async function loadDemoProject(key: DemoKey = 'qa5'): Promise<{ project: WorkspaceProject; partners: PartnerProfile[] }> {
  const demo = DEMOS[key];
  const data = await demo.load();
  const state: ProjectState = JSON.parse(JSON.stringify(data.state));
  const project: WorkspaceProject = {
    id: demo.id,
    state,
    snapshots: [],
    auditLogs: [
      {
        id: `log-demo-${Date.now()}-${key}`,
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
