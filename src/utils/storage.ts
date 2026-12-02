/**
 * Durable workspace persistence.
 *
 * Primary store: IndexedDB (hundreds of MB, survives quota pressure far better
 * than localStorage's ~5 MB). A compact mirror is also attempted in
 * localStorage so the data survives even if IndexedDB is wiped by the browser;
 * a mirror failure (quota) is reported but never crashes the app.
 */
import { CompanyProfile, PartnerProfile, WorkspaceData, WorkspaceProject } from '../types';
import { syncAutoLaborRates } from './calculations';

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  tradeNameAr: 'مؤسسة اركان المكان',
  tradeNameEn: 'Arkan Al Makan Est.',
  companyCode: 'ARK',
  crNumber: '7042008503',
  vatNumber: '',
  nationalAddress: '',
  generalManager: '',
  bankName: 'مصرف الراجحي',
  beneficiaryName: 'مؤسسة اركان المكان',
  accountNumber: '344000010006080596653',
  iban: 'SA7180000344608010596653',
};

export function mergeWithDefaultCompanyProfile(
  existing?: Partial<CompanyProfile> | null
): CompanyProfile {
  const cur = existing ?? {};
  type TextKey = Exclude<keyof CompanyProfile, 'logoDataUrl' | 'letterheadTopMm' | 'letterheadBottomMm'>;
  const pick = (k: TextKey): string => {
    const v = cur[k];
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : DEFAULT_COMPANY_PROFILE[k] ?? '';
  };
  return {
    tradeNameAr: pick('tradeNameAr'),
    tradeNameEn: pick('tradeNameEn'),
    companyCode: pick('companyCode') || 'ARK',
    crNumber: pick('crNumber'),
    vatNumber: pick('vatNumber'),
    nationalAddress: pick('nationalAddress'),
    generalManager: pick('generalManager'),
    bankName: pick('bankName'),
    beneficiaryName: pick('beneficiaryName'),
    accountNumber: pick('accountNumber'),
    iban: pick('iban'),
    logoDataUrl: typeof cur.logoDataUrl === 'string' && cur.logoDataUrl.startsWith('data:image/') ? cur.logoDataUrl : undefined,
    letterheadTopMm: typeof cur.letterheadTopMm === 'number' ? cur.letterheadTopMm : undefined,
    letterheadBottomMm: typeof cur.letterheadBottomMm === 'number' ? cur.letterheadBottomMm : undefined,
  };
}

const DB_NAME = 'mizan_workspace_db';
const DB_VERSION = 1;
const STORE = 'kv';
const KEY = 'workspace';

const LS_MIRROR_KEY = 'mizan_workspace_v2';

// Legacy keys from the original AI Studio build (migrated on first load)
const LEGACY_PROJECTS_KEY = 'ark_workspace_projects_v1';
const LEGACY_ACTIVE_KEY = 'ark_active_project_id_v1';
const LEGACY_PROJECT_KEY = 'ark_construction_project_v1';
const LEGACY_SNAPSHOTS_KEY = 'ark_project_snapshots_v1';
const LEGACY_AUDIT_KEY = 'ark_project_audit_log_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function idbGet<T>(key: string): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
      })
  );
}

function idbPut(key: string, value: unknown): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      })
  );
}

function isValidWorkspace(w: unknown): w is WorkspaceData {
  const ws = w as WorkspaceData;
  return (
    !!ws &&
    Array.isArray(ws.projects) &&
    ws.projects.length > 0 &&
    !!ws.projects[0]?.state?.projectInfo
  );
}

/** Collects every partner stored inside individual projects into one directory. */
export function mergePartnerDirectories(
  base: PartnerProfile[],
  more: PartnerProfile[] | undefined
): PartnerProfile[] {
  const out = [...base];
  for (const p of more ?? []) {
    const name = p.name.trim();
    if (!name) continue;
    const idx = out.findIndex((x) => x.role === p.role && x.name.trim() === name);
    if (idx < 0) out.push({ ...p, name });
    else {
      // fill blanks from the other copy, never overwrite existing values
      const cur = out[idx];
      out[idx] = {
        ...p,
        ...Object.fromEntries(Object.entries(cur).filter(([, v]) => v !== undefined && v !== '')),
      } as PartnerProfile;
    }
  }
  return out;
}

export function normalizeWorkspace(ws: WorkspaceData): WorkspaceData {
  let partners = ws.partners ?? [];
  for (const p of ws.projects) partners = mergePartnerDirectories(partners, p.state.partners);
  const activeId = ws.projects.some((p) => p.id === ws.activeId) ? ws.activeId : ws.projects[0].id;
  const companyProfile = mergeWithDefaultCompanyProfile(ws.companyProfile);
  // Auto contractor rates are re-priced on load, so a change in the pricing rule reaches saved projects
  const projects = ws.projects.map((p) => {
    const s = p.state;
    const complete =
      Array.isArray(s?.boqItems) && Array.isArray(s?.materialRecipes) && Array.isArray(s?.progressMeasurements);
    const state = complete ? syncAutoLaborRates(s) : s;
    return state === p.state ? p : { ...p, state };
  });
  return { ...ws, version: 2, projects, partners, activeId, companyProfile };
}

function loadLegacyFromLocalStorage(): WorkspaceData | null {
  try {
    const raw = localStorage.getItem(LEGACY_PROJECTS_KEY);
    if (raw) {
      const projects = JSON.parse(raw) as WorkspaceProject[];
      if (Array.isArray(projects) && projects.length > 0 && projects[0]?.state?.projectInfo) {
        const activeId = localStorage.getItem(LEGACY_ACTIVE_KEY) ?? projects[0].id;
        return normalizeWorkspace({ version: 2, projects, activeId, partners: [] });
      }
    }
    const single = localStorage.getItem(LEGACY_PROJECT_KEY);
    if (single) {
      const state = JSON.parse(single);
      if (state?.projectInfo && Array.isArray(state.boqItems)) {
        const snaps = JSON.parse(localStorage.getItem(LEGACY_SNAPSHOTS_KEY) ?? '[]');
        const logs = JSON.parse(localStorage.getItem(LEGACY_AUDIT_KEY) ?? '[]');
        return normalizeWorkspace({
          version: 2,
          projects: [
            {
              id: 'proj-1',
              state,
              snapshots: Array.isArray(snaps) ? snaps : [],
              auditLogs: Array.isArray(logs) ? logs : [],
              updatedAt: new Date().toISOString(),
            },
          ],
          activeId: 'proj-1',
          partners: [],
        });
      }
    }
  } catch {
    /* fall through */
  }
  return null;
}

function loadMirror(): WorkspaceData | null {
  try {
    const raw = localStorage.getItem(LS_MIRROR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidWorkspace(parsed) ? normalizeWorkspace(parsed) : null;
  } catch {
    return null;
  }
}

function newerOf(a: WorkspaceData | null, b: WorkspaceData | null): WorkspaceData | null {
  if (!a) return b;
  if (!b) return a;
  const ta = Math.max(...a.projects.map((p) => Date.parse(p.updatedAt) || 0));
  const tb = Math.max(...b.projects.map((p) => Date.parse(p.updatedAt) || 0));
  return tb > ta ? b : a;
}

export interface LoadResult {
  workspace: WorkspaceData | null;
  source: 'indexeddb' | 'mirror' | 'legacy' | 'none';
  idbAvailable: boolean;
}

export async function loadWorkspace(): Promise<LoadResult> {
  let idbData: WorkspaceData | null = null;
  let idbAvailable = true;
  try {
    const v = await idbGet<WorkspaceData>(KEY);
    if (isValidWorkspace(v)) idbData = normalizeWorkspace(v);
  } catch {
    idbAvailable = false;
  }
  const mirror = loadMirror();
  const best = newerOf(idbData, mirror);
  if (best) return { workspace: best, source: best === idbData ? 'indexeddb' : 'mirror', idbAvailable };
  const legacy = loadLegacyFromLocalStorage();
  if (legacy) return { workspace: legacy, source: 'legacy', idbAvailable };
  return { workspace: null, source: 'none', idbAvailable };
}

export interface SaveResult {
  ok: boolean;
  /** false when the localStorage mirror could not be written (e.g. quota) */
  mirrored: boolean;
  error?: string;
}

export async function saveWorkspace(ws: WorkspaceData): Promise<SaveResult> {
  let primaryOk = false;
  let error: string | undefined;
  try {
    await idbPut(KEY, ws);
    primaryOk = true;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  let mirrored = false;
  try {
    localStorage.setItem(LS_MIRROR_KEY, JSON.stringify(ws));
    mirrored = true;
  } catch (e) {
    if (!primaryOk) error = e instanceof Error ? e.message : String(e);
    // Mirror too big for localStorage: drop it rather than keep a stale copy
    // that could later look "newer" than nothing.
    try {
      localStorage.removeItem(LS_MIRROR_KEY);
    } catch {
      /* ignore */
    }
  }

  return { ok: primaryOk || mirrored, mirrored, error };
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* ignore */
  }
  return false;
}

export async function estimateStorage(): Promise<{ usedMb: number; quotaMb: number } | null> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est) return null;
    return {
      usedMb: Math.round(((est.usage ?? 0) / 1024 / 1024) * 10) / 10,
      quotaMb: Math.round((est.quota ?? 0) / 1024 / 1024),
    };
  } catch {
    return null;
  }
}

// ---------- Backup file (JSON) ----------

export const BACKUP_FORMAT = 'mizan-backup';

export function buildBackupBlob(ws: WorkspaceData): Blob {
  const payload = { format: BACKUP_FORMAT, exportedAt: new Date().toISOString(), workspace: ws };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function parseBackupFile(file: File): Promise<WorkspaceData> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const ws = parsed?.format === BACKUP_FORMAT ? parsed.workspace : parsed;
  if (!isValidWorkspace(ws)) throw new Error('Invalid backup file');
  return normalizeWorkspace(ws);
}

/** Last-resort raw read used by the crash screen. */
export async function readRawWorkspaceForRescue(): Promise<WorkspaceData | null> {
  try {
    const r = await loadWorkspace();
    return r.workspace;
  } catch {
    return null;
  }
}
