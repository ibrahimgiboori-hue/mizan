# Mizan Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Single-Tenant Ownership**: A user (`request.auth.uid`) may ONLY read, create, update, or delete `/users/{userId}` and `/users/{userId}/projects/{projectId}` when `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. **Master Gate Relational Sync**: Every project document under `/users/{userId}/projects/{projectId}` requires the parent `/users/{userId}` document to exist (`exists` / `existsAfter`) with `ownerId == request.auth.uid`.
3. **Immutable Identity & Timestamps**: `ownerId`, `projectId`, and `createdAt` can never change after creation. `createdAt` (on create) and `updatedAt` (on create/update) MUST equal `request.time`.
4. **Strict Schema & No Shadow Fields**: Both create (`hasAll` + `hasOnly`) and update (`affectedKeys().hasOnly(...)`) reject any undeclared fields.
5. **Bounded Arrays & Path ID Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`. All lists (`partners`, `snapshots`, `auditLogs`, `generatedReports`) enforce strict maximum sizes and element type checks.

## 2. The Dirty Dozen Adversarial Payloads (All MUST fail with PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/users/alice` with `auth == null`.
2. **Unverified Email Spoof**: Writing `/users/alice` with `auth.uid == 'alice'` and `auth.token.email_verified == false`.
3. **Cross-Tenant Read**: User `bob` reading `/users/alice/projects/proj-1`.
4. **Cross-Tenant Identity Spoof**: User `bob` creating `/users/bob/projects/proj-1` with `ownerId: 'alice'`.
5. **Shadow Ghost Field Injection**: User `alice` creating `/users/alice` with extra field `isAdmin: true`.
6. **Shadow Update Injection**: User `alice` updating `/users/alice` with extra field `tier: 'enterprise'`.
7. **Immutable Field Mutation**: User `alice` updating `createdAt` or `ownerId` on `/users/alice/projects/proj-1`.
8. **Client-Forged Timestamp**: User `alice` creating `/users/alice` with a client timestamp instead of `serverTimestamp()` (`request.time`).
9. **ID Poisoning Attack**: Creating `/users/alice/projects/${'a'.repeat(200)}` or containing invalid characters `../hack`.
10. **Denial-of-Wallet Oversized Array**: Writing `partners` with `501` entries or `snapshots` with `31` entries.
11. **Value Poisoning**: Updating `activeProjectId` with a boolean `true` or a 200-char string.
12. **Orphaned Project Write**: Creating `/users/alice/projects/proj-1` when parent `/users/alice` does not exist in the database or batch.
