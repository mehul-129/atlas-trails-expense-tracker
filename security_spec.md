# Atlas Trails Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & Email Verification**: No read or write is permitted when `request.auth == null` or `request.auth.token.email_verified != true`.
2. **Master Gate & Workspace Isolation**: Every subcollection under `/workspaces/{workspaceId}` verifies that `/workspaces/{workspaceId}` exists and the caller is a verified workspace member (or bootstrapped/global admin) whose `resource.data.workspaceId == workspaceId`.
3. **Admin-Only Accounting Mutations**: Only verified workspace admins (bootstrapped owner `mehulmaheshwari0009@gmail.com`, `/admins/{uid}`, or workspace member with `role == 'admin'`) can create, update, or delete company accounts, transactions, bills, salaries, or opening balance/locked months.
4. **PII Isolation**: User profiles (`/users/{uid}`), invites (`/invites/{inviteId}`), and account email records (`/accountContacts/{accountId}`) containing email PII are strictly isolated from non-admin workspace members. Non-PII ledger cards in `/accounts/{accountId}` exclude `email`.
5. **Immutable Salary Lock**: `initialSalary` and `employeeName` on `/salaries/{salaryId}` are immutable after creation (`isLocked == true`). Updates are restricted to formal revisions (`currentSalary`, `revisions`, `updatedAt`).
6. **Terminal Bill Lock & Month-End Lock**: Paid bills (`status == 'Paid'`) lock settlement fields unless overridden by a workspace admin. Transactions cannot be created or deleted if `date[0:7]` is present in the parent workspace's `lockedMonths` list.
7. **Append-Only Audit Logs**: `/auditLogs/{logId}` supports `create` and `read` only; `update` and `delete` are permanently denied (`if false`).
8. **Strict Schemas & Temporal Integrity**: Every `create` checks `keys().hasAll(...)` + `keys().hasOnly(...)`, `ownerUid == request.auth.uid`, and `createdAt == request.time`. Every `update` checks `affectedKeys().hasOnly(...)`, `updatedAt == request.time`, and immutable `createdAt`/`ownerUid`.

---

## 2. The "Dirty Dozen" Adversarial Payloads

All 12 payloads below MUST fail with `PERMISSION_DENIED`:

1. **Unauthenticated Read/Write**: `request.auth == null` attempting `getDoc(/workspaces/atlas-trails/transactions/tx-1)`.
2. **Unverified Email Spoofing**: `request.auth = { uid: 'attacker', token: { email: 'mehulmaheshwari0009@gmail.com', email_verified: false } }` attempting `setDoc(/workspaces/atlas-trails/transactions/tx-evil, ...)`.
3. **Ghost / Shadow Field Injection**: Authenticated admin sending valid transaction plus `"isSuperVerified": true` on `create`.
4. **Self-Privilege Escalation on Member Create**: Non-admin user creating `/users/attacker` or `/workspaces/atlas-trails/members/attacker` with `role: "admin"` without an admin-issued invite.
5. **Identity Spoofing (`ownerUid` mismatch)**: Authenticated admin creating a transaction with `ownerUid: "someone-else"`.
6. **ID Poisoning (Oversized/Invalid Doc ID)**: Sending document ID `../../etc/passwd` or a 300-character string to `/workspaces/atlas-trails/transactions/{txId}`.
7. **PII Blanket Read Attack**: Non-admin workspace member attempting `getDoc(/workspaces/atlas-trails/accountContacts/nitin)` or `getDoc(/users/other-uid)`.
8. **Unscoped List Query**: Non-member verified user calling `getDocs(collection(db, 'workspaces/atlas-trails/transactions'))`.
9. **Non-Admin Accounting Mutation**: Read-only workspace member (`role: 'member'`) attempting `addDoc(/workspaces/atlas-trails/transactions, ...)` or `deleteDoc(...)`.
10. **Salary Lock Tampering**: Attempting `updateDoc(/workspaces/atlas-trails/salaries/sal-rahul, { initialSalary: 50000, updatedAt: serverTimestamp() })`.
11. **Audit Log Erasure/Tampering**: Any user (even admin) attempting `updateDoc` or `deleteDoc` on `/workspaces/atlas-trails/auditLogs/aud-1`.
12. **Client-Forged Timestamp / Locked Month Bypass**: Sending `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` OR posting a transaction whose `date` falls in `workspace.lockedMonths`.
