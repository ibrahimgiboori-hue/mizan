import { PartnerProfile, ProjectState, ReportDocumentData, WorkspaceProject } from '../types';

/** The built-in demo project keeps one fixed id, so it can be found, reopened or reset. */
export const DEMO_PROJECT_ID = 'demo-ufuq-hq-2026';

export const isDemoProject = (p: Pick<WorkspaceProject, 'id'>): boolean => p.id === DEMO_PROJECT_ID;

interface DemoFile {
  state: ProjectState;
  generatedReports: ReportDocumentData[];
  partners: PartnerProfile[];
}

/**
 * A full year on a 10M SAR office building (Jan – Dec 2026), entered through the screens:
 * owner certificates and receipts, advance and retention, suppliers, subcontractors, equipment,
 * petty cash, a variation order, price rises and a late owner payment. Loaded on demand.
 */
export async function loadDemoProject(): Promise<{ project: WorkspaceProject; partners: PartnerProfile[] }> {
  const data = (await import('../data/demo-project.json')).default as unknown as DemoFile;
  const state: ProjectState = JSON.parse(JSON.stringify(data.state));
  const project: WorkspaceProject = {
    id: DEMO_PROJECT_ID,
    state,
    snapshots: [],
    auditLogs: [
      {
        id: `log-demo-${Date.now()}`,
        timestamp: new Date().toISOString(),
        category: 'project',
        summaryAr: 'تحميل المشروع التجريبي (مبنى إداري — سنة كاملة)',
        summaryEn: 'Loaded the demo project (office building — full year)',
        entityRef: state.projectInfo.quotationRef,
      },
    ],
    generatedReports: JSON.parse(JSON.stringify(data.generatedReports ?? [])),
    updatedAt: new Date().toISOString(),
  };
  return { project, partners: data.partners ?? [] };
}
