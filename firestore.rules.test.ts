/**
 * Phase 0 Security TDD Specification for Mizan Firestore Rules.
 * Verifies that all "Dirty Dozen" payloads are rejected with PERMISSION_DENIED
 * and valid owner-scoped operations succeed.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: { uid: string; emailVerified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on user workspace',
    actor: null,
    operation: 'get',
    path: '/users/alice',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email write rejected',
    actor: { uid: 'alice', emailVerified: false },
    operation: 'create',
    path: '/users/alice',
    payload: { ownerId: 'alice', activeProjectId: 'proj-1', partners: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-tenant project read rejected',
    actor: { uid: 'bob', emailVerified: true },
    operation: 'get',
    path: '/users/alice/projects/proj-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing via mismatched ownerId rejected',
    actor: { uid: 'bob', emailVerified: true },
    operation: 'create',
    path: '/users/bob/projects/proj-1',
    payload: { ownerId: 'alice', projectId: 'proj-1', state: {}, snapshots: [], auditLogs: [], generatedReports: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow ghost field on create rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice',
    payload: { ownerId: 'alice', activeProjectId: 'proj-1', partners: [], isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field on update rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice',
    payload: { tier: 'enterprise' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable createdAt/ownerId mutation rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice/projects/proj-1',
    payload: { ownerId: 'bob' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged timestamp rejected (must equal request.time)',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: '/users/alice',
    payload: { ownerId: 'alice', activeProjectId: 'proj-1', partners: [], createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning with >128 chars or invalid chars rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'create',
    path: `/users/alice/projects/${'x'.repeat(200)}`,
    payload: { ownerId: 'alice', projectId: 'x'.repeat(200), state: {}, snapshots: [], auditLogs: [], generatedReports: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized partners array (>500) rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice',
    payload: { partners: Array.from({ length: 501 }, (_, i) => ({ id: `p-${i}` })) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning on whitelisted key rejected',
    actor: { uid: 'alice', emailVerified: true },
    operation: 'update',
    path: '/users/alice',
    payload: { activeProjectId: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphaned project creation without parent user doc rejected',
    actor: { uid: 'charlie', emailVerified: true },
    operation: 'create',
    path: '/users/charlie/projects/proj-1',
    payload: { ownerId: 'charlie', projectId: 'proj-1', state: {}, snapshots: [], auditLogs: [], generatedReports: [] },
    expected: 'PERMISSION_DENIED',
  },
];
