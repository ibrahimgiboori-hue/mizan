import { signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { CompanyProfile, ProjectState, WorkspaceData, WorkspaceProject } from '../types';
import { normalizeWorkspace } from './storage';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return ID_PATTERN.test(cleaned) ? cleaned : fallback;
}

function sanitizeCompanyProfile(raw: unknown): CompanyProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const str = (k: string, max: number) =>
    typeof r[k] === 'string' ? (r[k] as string).trim().slice(0, max) : '';
  return {
    tradeNameAr: str('tradeNameAr', 200),
    tradeNameEn: str('tradeNameEn', 200),
    companyCode: str('companyCode', 12) || 'ARK',
    crNumber: str('crNumber', 64),
    vatNumber: str('vatNumber', 32),
    nationalAddress: str('nationalAddress', 300),
    generalManager: str('generalManager', 120),
    bankName: str('bankName', 120),
    beneficiaryName: str('beneficiaryName', 200),
    accountNumber: str('accountNumber', 64),
    iban: str('iban', 64),
  };
}

/** Recursively removes undefined values so Firestore never rejects payloads. */
function stripUndefined<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
}

function isoFromField(v: unknown): string {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (typeof v === 'string') return v;
  return new Date().toISOString();
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutGoogle() {
  return signOut(auth);
}

/**
 * Loads the signed-in user's workspace from Firestore.
 * Returns null if the user has not saved any cloud workspace yet.
 */
export async function loadCloudWorkspace(uid: string): Promise<WorkspaceData | null> {
  const metaPath = `users/${uid}`;
  const projectsPath = `users/${uid}/projects`;

  let metaSnap;
  try {
    metaSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  if (!metaSnap.exists()) return null;
  const meta = metaSnap.data();

  let projectsSnap;
  try {
    const q = query(collection(db, 'users', uid, 'projects'), where('ownerId', '==', uid));
    projectsSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  const projects: WorkspaceProject[] = [];
  projectsSnap.forEach((docSnap) => {
    const d = docSnap.data();
    if (!d?.state?.projectInfo) return;
    projects.push({
      id: typeof d.projectId === 'string' ? d.projectId : docSnap.id,
      state: d.state as ProjectState,
      snapshots: Array.isArray(d.snapshots) ? d.snapshots : [],
      auditLogs: Array.isArray(d.auditLogs) ? d.auditLogs : [],
      generatedReports: Array.isArray(d.generatedReports) ? d.generatedReports : [],
      updatedAt: isoFromField(d.updatedAt),
    });
  });

  if (projects.length === 0) return null;

  return normalizeWorkspace({
    version: 2,
    projects,
    activeId: typeof meta.activeProjectId === 'string' ? meta.activeProjectId : projects[0].id,
    partners: Array.isArray(meta.partners) ? meta.partners : [],
    companyProfile: sanitizeCompanyProfile(meta.companyProfile),
    lastBackupAt: typeof meta.lastBackupAt === 'string' ? meta.lastBackupAt : undefined,
  });
}

/**
 * Saves the workspace atomically to Firestore under `/users/{uid}` and
 * `/users/{uid}/projects/{projectId}`, strictly adhering to blueprint bounds
 * and server timestamps.
 */
export async function saveCloudWorkspace(
  uid: string,
  ws: WorkspaceData,
  knownCloudProjectIds: Set<string>,
  hasCloudMeta: boolean
): Promise<{ savedProjectIds: Set<string>; hasMeta: boolean }> {
  const metaPath = `users/${uid}`;
  const batch = writeBatch(db);

  const sanitizedProjects = ws.projects.map((p, idx) => ({
    ...p,
    id: sanitizeId(p.id, `proj-${idx + 1}`),
  }));
  const activeProjectId = sanitizeId(
    ws.activeId,
    sanitizedProjects[0]?.id ?? 'proj-1'
  );

  // Enforce blueprint volumetric limits defensively before writing
  const boundedPartners = stripUndefined((ws.partners ?? []).slice(0, 500));

  const boundedCompanyProfile = sanitizeCompanyProfile(ws.companyProfile);

  const userRef = doc(db, 'users', uid);
  if (!hasCloudMeta) {
    const createMeta: Record<string, unknown> = {
      ownerId: uid,
      activeProjectId,
      partners: boundedPartners,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (boundedCompanyProfile) createMeta.companyProfile = boundedCompanyProfile;
    if (ws.lastBackupAt) createMeta.lastBackupAt = ws.lastBackupAt.slice(0, 64);
    batch.set(userRef, createMeta);
  } else {
    const updateMeta: Record<string, unknown> = {
      activeProjectId,
      partners: boundedPartners,
      updatedAt: serverTimestamp(),
    };
    if (boundedCompanyProfile) updateMeta.companyProfile = boundedCompanyProfile;
    if (ws.lastBackupAt) updateMeta.lastBackupAt = ws.lastBackupAt.slice(0, 64);
    batch.update(userRef, updateMeta);
  }

  const nextIds = new Set<string>();
  for (const proj of sanitizedProjects) {
    nextIds.add(proj.id);
    const projRef = doc(db, 'users', uid, 'projects', proj.id);
    const { partners: _omitPartners, companyProfile: _omitCompanyProfile, ...cleanState } = proj.state;
    const boundedState = stripUndefined(cleanState);
    const boundedSnapshots = stripUndefined((proj.snapshots ?? []).slice(0, 30));
    const boundedAuditLogs = stripUndefined((proj.auditLogs ?? []).slice(0, 500));
    const boundedReports = stripUndefined((proj.generatedReports ?? []).slice(0, 200));

    if (!knownCloudProjectIds.has(proj.id)) {
      batch.set(projRef, {
        ownerId: uid,
        projectId: proj.id,
        state: boundedState,
        snapshots: boundedSnapshots,
        auditLogs: boundedAuditLogs,
        generatedReports: boundedReports,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(projRef, {
        state: boundedState,
        snapshots: boundedSnapshots,
        auditLogs: boundedAuditLogs,
        generatedReports: boundedReports,
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Delete projects that were removed locally
  for (const oldId of knownCloudProjectIds) {
    if (!nextIds.has(oldId)) {
      batch.delete(doc(db, 'users', uid, 'projects', oldId));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, metaPath);
  }

  return { savedProjectIds: nextIds, hasMeta: true };
}

/**
 * Subscribes to live Firestore changes for the verified user so edits from
 * another device appear automatically without refreshing.
 */
export function subscribeCloudWorkspace(
  uid: string,
  onRemoteUpdate: (ws: WorkspaceData, cloudIds: Set<string>) => void
): () => void {
  let latestMeta: Record<string, unknown> | null = null;
  let latestProjects: WorkspaceProject[] | null = null;
  let latestIds = new Set<string>();

  const emitIfReady = () => {
    if (!latestMeta || !latestProjects || latestProjects.length === 0) return;
    const merged = normalizeWorkspace({
      version: 2,
      projects: latestProjects,
      activeId:
        typeof latestMeta.activeProjectId === 'string'
          ? latestMeta.activeProjectId
          : latestProjects[0].id,
      partners: Array.isArray(latestMeta.partners) ? latestMeta.partners : [],
      companyProfile: sanitizeCompanyProfile(latestMeta.companyProfile),
      lastBackupAt:
        typeof latestMeta.lastBackupAt === 'string' ? latestMeta.lastBackupAt : undefined,
    });
    onRemoteUpdate(merged, new Set(latestIds));
  };

  const unsubMeta = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) return;
      latestMeta = snap.data();
      emitIfReady();
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }
  );

  const q = query(collection(db, 'users', uid, 'projects'), where('ownerId', '==', uid));
  const unsubProjects = onSnapshot(
    q,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      const list: WorkspaceProject[] = [];
      const ids = new Set<string>();
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (!d?.state?.projectInfo) return;
        const pid = typeof d.projectId === 'string' ? d.projectId : docSnap.id;
        ids.add(pid);
        list.push({
          id: pid,
          state: d.state as ProjectState,
          snapshots: Array.isArray(d.snapshots) ? d.snapshots : [],
          auditLogs: Array.isArray(d.auditLogs) ? d.auditLogs : [],
          generatedReports: Array.isArray(d.generatedReports) ? d.generatedReports : [],
          updatedAt: isoFromField(d.updatedAt),
        });
      });
      latestProjects = list;
      latestIds = ids;
      emitIfReady();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/projects`);
    }
  );

  return () => {
    unsubMeta();
    unsubProjects();
  };
}
