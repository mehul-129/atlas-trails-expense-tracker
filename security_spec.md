# Atlas Trails Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Workspace Scoping (No Sign-In Gate)**: Sign-in is intentionally removed per user request so the Atlas Trails workspace opens directly in the browser. All operations are strictly scoped to `/workspaces/atlas-trails` (`isAtlasWorkspace(workspaceId)`) with a global default-deny catch-all (`allow read, write: if false;`) for every other path, including disabled legacy auth collections (`/users`, `/admins`, `members`, `invites`).
2. **Master Gate & Relational Sync**: Every subcollection under `/workspaces/{workspaceId}` verifies that `/workspaces/{workspaceId}` exists (`workspaceExists` or `existsAfter` on batch seed) and that `resource.data.workspaceId == workspaceId`.
3. **Immutable Salary Lock**: `initialSalary` and `employeeName` on `/salaries/{salaryId}` are immutable after creation (`isLocked == true`). Updates are restricted to formal revisions (`currentSalary`, `revisions`, `updatedAt`) or zero-reset of `0` initial salary records.
4. **Terminal Bill Lock & Month-End Lock**: Paid bills (`status == 'Paid'`) lock settlement fields unless updated only for `notes`. Transactions cannot be created, corrected, or deleted if `date[0:7]` is present in the parent workspace's `lockedMonths` list.
5. **Append-Only Audit Logs**: `/auditLogs/{logId}` supports `create`, `read`, and full workspace `delete` only; `update` is permanently denied (`allow update: if false;`).
6. **Strict Schemas & Temporal Integrity**: Every `create` checks `keys().hasAll(...)` + `keys().hasOnly(...)`, strict ID regex `^[a-zA-Z0-9_\-]+$`, bounded string/list/number sizes, and `createdAt == request.time`. Every `update` checks `isValid[Entity]`, `affectedKeys().hasOnly(...)`, `updatedAt == request.time`, and immutable `createdAt`/`ownerUid`.

---

## 2. The "Dirty Dozen" Adversarial Payloads

All 12 payloads below MUST fail with `PERMISSION_DENIED`:

1. **Unauthorized Workspace Access**: Attempting to read or create `/workspaces/other-company` instead of `/workspaces/atlas-trails`.
2. **Legacy Auth Collection Access**: Attempting to read or write `/users/{uid}`, `/admins/{uid}`, `/workspaces/atlas-trails/members/{uid}`, or `/workspaces/atlas-trails/invites/{inviteId}`.
3. **Ghost / Shadow Field Injection**: Sending valid transaction payload plus `"isSuperVerified": true` on `create`.
4. **Orphan Subcollection Write**: Creating `/workspaces/atlas-trails/transactions/tx-evil` when the parent `/workspaces/atlas-trails` document does not exist (and is not being atomically created).
5. **Owner/Creator Immutability Bypass**: Updating `ownerUid` or `createdBy` on an existing transaction or bill.
6. **ID Poisoning (Oversized/Invalid Doc ID)**: Sending document ID `../../etc/passwd` or a 300-character string to `/workspaces/atlas-trails/transactions/{txId}`.
7. **Unscoped Cross-Workspace List Query**: Querying `/workspaces/other-company/transactions` or reading documents whose `workspaceId` does not match path `{workspaceId}`.
8. **Invalid Amount / Negative Salary**: Creating a transaction with `amount <= 0` or `amount > 100000000`, or a salary with negative `initialSalary`.
9. **Salary Lock Tampering**: Attempting `updateDoc(/workspaces/atlas-trails/salaries/sal-rahul, { initialSalary: 50000, updatedAt: serverTimestamp() })`.
10. **Terminal Paid Bill Tampering**: Attempting `updateDoc` on a `Paid` bill to change `paidAmount` or `totalAmount`.
11. **Audit Log Tampering**: Attempting `updateDoc` on `/workspaces/atlas-trails/auditLogs/aud-1`.
12. **Client-Forged Timestamp / Locked Month Bypass**: Sending `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` OR posting/deleting a transaction whose `date` falls in `workspace.lockedMonths`.
