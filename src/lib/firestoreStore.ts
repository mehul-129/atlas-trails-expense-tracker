import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type FieldValue,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  calculateGstBreakdown,
  deriveVoucherLines,
  generateVoucherNumber,
  inferVoucherType,
  resolveCoaForCategory,
} from './accountingEngine.ts';
import { applyAiActions, type AiAction, type AppliedAiActionResult } from './aiActions.ts';
import { computeCurrentSalary } from './finance.ts';
import {
  FIXED_ACCOUNT_HOLDERS,
  INITIAL_COMPANY_OPENING_BALANCE,
  INITIAL_SEED_SALARIES,
} from './seedData.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type AccountRole,
  type AuditLogEntry,
  type BillRecord,
  type BillSettlementStatus,
  type GstMode,
  type GstRate,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
  type SalaryRecord,
  type SalaryRevision,
  type VoucherLine,
  type VoucherType,
} from './types.ts';

export const WORKSPACE_ID = 'atlas-trails';
export const BOOTSTRAP_ADMIN_EMAIL = 'mehulmaheshwari0009@gmail.com';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export interface WorkspaceInviteRecord {
  id: string;
  workspaceId: string;
  email: string;
  role: AccountRole;
  linkedAccountId: string;
}

export const WIPE_MARKER_KEY = 'atlas_trails_db_wiped';

export function isDbWipedLocally(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(WIPE_MARKER_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDbWipedLocally(wiped: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (wiped) {
      localStorage.setItem(WIPE_MARKER_KEY, '1');
    } else {
      localStorage.removeItem(WIPE_MARKER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export interface WorkspaceAccessResult {
  authorized: boolean;
  workspaceRole: AccountRole;
  linkedAccountId: string;
  userEmail: string;
  activeAccountId: string;
  isGuest?: boolean;
  workspaceEmpty?: boolean;
  reason?: string;
}

function shortId(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}-${shortId()}`;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function computeBillStatus(
  totalAmount: number,
  paidAmount: number,
  dueDate: string,
): BillSettlementStatus {
  if (paidAmount >= totalAmount - 0.01) return 'Paid';
  if (paidAmount > 0.01) return 'Partially Paid';
  const today = new Date().toISOString().slice(0, 10);
  if (dueDate && dueDate < today) return 'Overdue';
  return 'Unpaid';
}

function buildTransactionDoc(
  tx: LedgerTransaction,
  ownerUid: string,
  includeCreatedAt: boolean,
): Record<string, unknown> {
  const docObj: Record<string, unknown> = {
    id: tx.id,
    workspaceId: WORKSPACE_ID,
    date: clampStr(tx.date, 10),
    type: tx.type,
    voucherType: tx.voucherType ?? inferVoucherType(tx),
    voucherNumber: clampStr(tx.voucherNumber || tx.id, 64),
    coaId: clampStr(tx.coaId || 'coa-exp-office', 128),
    coaName: clampStr(tx.coaName || 'Office & Admin', 120),
    accountId: sanitizeId(tx.accountId, 'acc'),
    accountName: clampStr(tx.accountName, 60),
    category: clampStr(tx.category, 80),
    payee: clampStr(tx.payee, 120),
    description: clampStr(tx.description, 240),
    amount: round2(tx.amount),
    baseAmount: round2(tx.baseAmount ?? tx.amount),
    gstRate: tx.gstRate === 5 || tx.gstRate === 12 || tx.gstRate === 18 ? tx.gstRate : 0,
    gstMode: tx.gstMode === 'igst' ? 'igst' : 'cgst_sgst',
    gstAmount: round2(tx.gstAmount ?? 0),
    cgstAmount: round2(tx.cgstAmount ?? 0),
    sgstAmount: round2(tx.sgstAmount ?? 0),
    igstAmount: round2(tx.igstAmount ?? 0),
    paymentMode: PAYMENT_MODES.includes(tx.paymentMode) ? tx.paymentMode : 'UPI',
    isAdjustment: Boolean(tx.isAdjustment),
    reconciled: Boolean(tx.reconciled),
    lines: (tx.lines ?? []).slice(0, 10).map((l) => ({
      coaId: clampStr(l.coaId, 128),
      coaName: clampStr(l.coaName, 120),
      debit: round2(l.debit),
      credit: round2(l.credit),
    })),
    createdBy: clampStr(tx.createdBy, 128),
    ownerUid,
    createdAtIso: clampStr(tx.createdAt || new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    docObj.createdAt = serverTimestamp();
  }
  if (tx.contraDirection === 'bank_to_cash' || tx.contraDirection === 'cash_to_bank') {
    docObj.contraDirection = tx.contraDirection;
  }
  if (typeof tx.tdsRate === 'number' && tx.tdsRate > 0) {
    docObj.tdsRate = Math.min(30, round2(tx.tdsRate));
  }
  if (typeof tx.tdsAmount === 'number' && tx.tdsAmount > 0) {
    docObj.tdsAmount = round2(tx.tdsAmount);
  }
  if (tx.invoiceNumber) {
    docObj.invoiceNumber = clampStr(tx.invoiceNumber, 60);
  }
  if (tx.partyGstin) {
    docObj.partyGstin = clampStr(tx.partyGstin.toUpperCase(), 20);
  }
  if (tx.billAttachmentName) {
    docObj.billAttachmentName = clampStr(tx.billAttachmentName, 120);
  }
  if (tx.reconciledDate) {
    docObj.reconciledDate = clampStr(tx.reconciledDate, 10);
  }
  return docObj;
}

function buildAuditDoc(params: {
  actor: AccountHolder;
  action: string;
  details: string;
  reference?: string;
  ownerUid: string;
}): { id: string; data: Record<string, unknown> } {
  const id = `aud-${shortId()}`;
  const data: Record<string, unknown> = {
    id,
    workspaceId: WORKSPACE_ID,
    timestamp: new Date().toISOString(),
    actorId: clampStr(params.actor.id, 128),
    actorName: clampStr(params.actor.name, 60),
    action: clampStr(params.action, 80),
    details: clampStr(params.details, 400),
    ownerUid: params.ownerUid,
    createdAt: serverTimestamp(),
  };
  if (params.reference) {
    data.reference = clampStr(params.reference, 120);
  }
  return { id, data };
}

export async function ensureWorkspaceAccess(user: User): Promise<WorkspaceAccessResult> {
  if (user.isAnonymous) {
    return {
      authorized: true,
      workspaceRole: 'member',
      linkedAccountId: 'guest',
      userEmail: 'Guest (View-Only)',
      activeAccountId: 'guest',
      isGuest: true,
    };
  }

  const email = (user.email ?? '').trim().toLowerCase();
  const displayName = clampStr(user.displayName || email.split('@')[0] || 'User', 100, 'User');
  const isBootstrapOwner = user.emailVerified && email === BOOTSTRAP_ADMIN_EMAIL;

  if (!user.emailVerified) {
    return {
      authorized: false,
      workspaceRole: 'member',
      linkedAccountId: 'nitin',
      userEmail: email,
      activeAccountId: 'nitin',
      reason: 'Your Google account email must be verified before accessing Atlas Trails.',
    };
  }

  // If the admin explicitly wiped the database, keep Firestore empty until they add data again
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  let wsExists = false;
  try {
    const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
    wsExists = wsSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, wsPath);
  }

  if (wsExists && isDbWipedLocally()) {
    setDbWipedLocally(false);
  }

  if (!wsExists && isBootstrapOwner && isDbWipedLocally()) {
    return {
      authorized: true,
      workspaceRole: 'admin',
      linkedAccountId: 'nitin',
      userEmail: email,
      activeAccountId: 'nitin',
      workspaceEmpty: true,
    };
  }

  if (!wsExists && !isBootstrapOwner) {
    return {
      authorized: false,
      workspaceRole: 'member',
      linkedAccountId: 'rahul',
      userEmail: email,
      activeAccountId: 'rahul',
      reason: `No Atlas Trails workspace data exists yet. Ask Admin (${BOOTSTRAP_ADMIN_EMAIL}) to initialize or invite your account.`,
    };
  }

  // 1. Ensure /users/{uid} private profile exists
  const userPath = `users/${user.uid}`;
  let activeAccountId = 'nitin';
  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (!userSnap.exists()) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        email: clampStr(email, 150),
        displayName,
        activeAccountId: 'nitin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingProfile = userSnap.data() as { activeAccountId?: string };
      if (existingProfile.activeAccountId) {
        activeAccountId = existingProfile.activeAccountId;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  // 2. Check global admin status for bootstrapped owner
  if (isBootstrapOwner) {
    const adminPath = `admins/${user.uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', user.uid), {
          uid: user.uid,
          email: clampStr(email, 150),
          role: 'admin',
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, adminPath);
    }
  }

  // 3. Bootstrap /workspaces/atlas-trails (for bootstrap owner when not wiped)
  if (isBootstrapOwner && !wsExists) {
    await seedWorkspaceBatch(user, email, displayName);
    return {
      authorized: true,
      workspaceRole: 'admin',
      linkedAccountId: 'nitin',
      userEmail: email,
      activeAccountId,
    };
  }

  // 4. Workspace exists: check member doc or admin/invite eligibility
  const memberPath = `workspaces/${WORKSPACE_ID}/members/${user.uid}`;
  try {
    const memberSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID, 'members', user.uid));
    if (memberSnap.exists()) {
      const m = memberSnap.data() as { role?: AccountRole; linkedAccountId?: string };
      const workspaceRole: AccountRole = isBootstrapOwner || m.role === 'admin' ? 'admin' : 'member';
      const linked = m.linkedAccountId || 'nitin';
      return {
        authorized: true,
        workspaceRole,
        linkedAccountId: linked,
        userEmail: email,
        activeAccountId: workspaceRole === 'admin' ? activeAccountId : linked,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, memberPath);
  }

  if (isBootstrapOwner) {
    try {
      await setDoc(doc(db, 'workspaces', WORKSPACE_ID, 'members', user.uid), {
        uid: user.uid,
        workspaceId: WORKSPACE_ID,
        email: clampStr(email, 150),
        displayName,
        role: 'admin',
        linkedAccountId: 'nitin',
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, memberPath);
    }
    return {
      authorized: true,
      workspaceRole: 'admin',
      linkedAccountId: 'nitin',
      userEmail: email,
      activeAccountId,
    };
  }

  // Check if user's verified Google email has an admin-issued invite
  const invitesPath = `workspaces/${WORKSPACE_ID}/invites`;
  try {
    const inviteQuery = query(
      collection(db, 'workspaces', WORKSPACE_ID, 'invites'),
      where('workspaceId', '==', WORKSPACE_ID),
      where('email', '==', email),
      limit(1),
    );
    const inviteSnap = await getDocs(inviteQuery);
    if (!inviteSnap.empty) {
      const inviteDoc = inviteSnap.docs[0];
      const invite = inviteDoc.data() as WorkspaceInviteRecord;
      await setDoc(doc(db, 'workspaces', WORKSPACE_ID, 'members', user.uid), {
        uid: user.uid,
        workspaceId: WORKSPACE_ID,
        email: clampStr(email, 150),
        displayName,
        role: invite.role === 'admin' ? 'admin' : 'member',
        linkedAccountId: invite.linkedAccountId || 'rahul',
        inviteId: inviteDoc.id,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        authorized: true,
        workspaceRole: invite.role === 'admin' ? 'admin' : 'member',
        linkedAccountId: invite.linkedAccountId || 'rahul',
        userEmail: email,
        activeAccountId: invite.role === 'admin' ? activeAccountId : invite.linkedAccountId || 'rahul',
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, invitesPath);
  }

  return {
    authorized: false,
    workspaceRole: 'member',
    linkedAccountId: 'rahul',
    userEmail: email,
    activeAccountId: 'rahul',
    reason: `Signed in as ${email}. Ask an Atlas Trails Admin (${BOOTSTRAP_ADMIN_EMAIL}) to authorize your Google email in Company Settings.`,
  };
}

export async function saveActiveAccountPreference(uid: string, accountId: string): Promise<void> {
  if (isDbWipedLocally()) return;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return;
    await updateDoc(doc(db, 'users', uid), {
      activeAccountId: sanitizeId(accountId, 'nitin'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function seedWorkspaceBatch(user: User, email: string, displayName: string): Promise<void> {
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'workspaces', WORKSPACE_ID), {
      id: WORKSPACE_ID,
      name: 'Atlas Trails',
      ownerUid: user.uid,
      openingBalance: INITIAL_COMPANY_OPENING_BALANCE,
      lockedMonths: [],
      seeded: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'members', user.uid), {
      uid: user.uid,
      workspaceId: WORKSPACE_ID,
      email: clampStr(email, 150),
      displayName,
      role: 'admin',
      linkedAccountId: 'nitin',
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const acc of FIXED_ACCOUNT_HOLDERS) {
      batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'accounts', acc.id), {
        id: acc.id,
        workspaceId: WORKSPACE_ID,
        name: acc.name,
        username: acc.username,
        role: acc.role,
        designation: acc.designation,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'accountContacts', acc.id), {
        accountId: acc.id,
        workspaceId: WORKSPACE_ID,
        email: acc.email,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const sal of INITIAL_SEED_SALARIES) {
      batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', sal.id), {
        id: sal.id,
        workspaceId: WORKSPACE_ID,
        employeeName: sal.employeeName,
        roleTitle: sal.roleTitle,
        linkedAccountId: sal.linkedAccountId,
        initialSalary: sal.initialSalary,
        currentSalary: sal.currentSalary,
        isLocked: true,
        revisions: [],
        ownerUid: user.uid,
        createdAtIso: sal.createdAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, wsPath);
  }
}

export async function initializeDefaultWorkspaceInDb(user: User): Promise<void> {
  if (user.isAnonymous) {
    throw new Error('Guest users cannot initialize the workspace.');
  }
  const email = (user.email ?? '').trim().toLowerCase();
  const displayName = clampStr(user.displayName || email.split('@')[0] || 'Admin', 100, 'Admin');
  setDbWipedLocally(false);

  const userSnap = await getDoc(doc(db, 'users', user.uid));
  if (!userSnap.exists()) {
    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      email: clampStr(email, 150),
      displayName,
      activeAccountId: 'nitin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  const adminSnap = await getDoc(doc(db, 'admins', user.uid));
  if (!adminSnap.exists()) {
    await setDoc(doc(db, 'admins', user.uid), {
      uid: user.uid,
      email: clampStr(email, 150),
      role: 'admin',
      createdAt: serverTimestamp(),
    });
  }
  const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
  if (!wsSnap.exists()) {
    await seedWorkspaceBatch(user, email, displayName);
  }
}

async function deleteCollectionByQuery(qRef: ReturnType<typeof query>): Promise<number> {
  let totalDeleted = 0;
  while (true) {
    const snap = await getDocs(qRef);
    if (snap.empty) break;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
      totalDeleted += 1;
    }
    await batch.commit();
  }
  return totalDeleted;
}

export async function wipeAllDatabaseInfoInDb(): Promise<number> {
  let deleted = 0;
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
  try {
    const wsSnap = await getDoc(wsRef);
    if (wsSnap.exists()) {
      const subcollections = [
        'transactions',
        'bills',
        'salaries',
        'auditLogs',
        'accountContacts',
        'accounts',
        'invites',
        'members',
      ] as const;

      for (const sub of subcollections) {
        const q = query(
          collection(db, 'workspaces', WORKSPACE_ID, sub),
          where('workspaceId', '==', WORKSPACE_ID),
          limit(300),
        );
        deleted += await deleteCollectionByQuery(q);
      }

      await deleteDoc(wsRef);
      deleted += 1;
    }

    deleted += await deleteCollectionByQuery(
      query(collection(db, 'users'), where('uid', '>=', ''), limit(300)),
    );
    deleted += await deleteCollectionByQuery(
      query(collection(db, 'admins'), where('role', '==', 'admin'), limit(300)),
    );

    setDbWipedLocally(true);
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workspaces/${WORKSPACE_ID}`);
  }
}

export async function createCompanyAccountInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  existingAccounts: AccountHolder[];
  name: string;
  designation: string;
  email: string;
  role: AccountRole;
  initialSalary: number;
}): Promise<{ account: AccountHolder; salary: SalaryRecord }> {
  const name = clampStr(params.name, 60);
  const designation = clampStr(params.designation, 80);
  const baseSlug = sanitizeId(name, 'member').slice(0, 48);

  const duplicateName = params.existingAccounts.find(
    (a) => a.name.toLowerCase() === name.toLowerCase() || a.username.toLowerCase() === baseSlug,
  );
  if (duplicateName) {
    throw new Error(`An account for "${duplicateName.name}" already exists.`);
  }

  let id = baseSlug;
  let suffix = 2;
  while (params.existingAccounts.some((a) => a.id === id)) {
    id = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const email = clampStr(params.email || `${id}@atlastrails.in`, 150);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Provide a valid email address.');
  }

  const roundedSalary = round2(Math.max(0, params.initialSalary));
  const nowIso = new Date().toISOString();
  const account: AccountHolder = {
    id,
    name,
    username: id,
    email,
    role: params.role === 'admin' ? 'admin' : 'member',
    designation,
  };
  const salary: SalaryRecord = {
    id: `sal-${id}`,
    employeeName: name,
    roleTitle: `${designation} (${account.role === 'admin' ? 'Admin' : 'Account Holder'})`,
    linkedAccountId: id,
    initialSalary: roundedSalary,
    currentSalary: roundedSalary,
    isLocked: true,
    createdAt: nowIso,
    revisions: [],
  };

  setDbWipedLocally(false);
  const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
  const batch = writeBatch(db);

  if (!wsSnap.exists()) {
    const adminSnap = await getDoc(doc(db, 'admins', params.ownerUid));
    if (!adminSnap.exists()) {
      batch.set(doc(db, 'admins', params.ownerUid), {
        uid: params.ownerUid,
        email: clampStr(BOOTSTRAP_ADMIN_EMAIL, 150),
        role: 'admin',
        createdAt: serverTimestamp(),
      });
    }
    const userSnap = await getDoc(doc(db, 'users', params.ownerUid));
    if (!userSnap.exists()) {
      batch.set(doc(db, 'users', params.ownerUid), {
        uid: params.ownerUid,
        email: clampStr(BOOTSTRAP_ADMIN_EMAIL, 150),
        displayName: clampStr(params.actor.name || 'Admin', 100),
        activeAccountId: id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'workspaces', WORKSPACE_ID), {
      id: WORKSPACE_ID,
      name: 'Atlas Trails',
      ownerUid: params.ownerUid,
      openingBalance: 0,
      lockedMonths: [],
      seeded: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'members', params.ownerUid), {
      uid: params.ownerUid,
      workspaceId: WORKSPACE_ID,
      email: clampStr(BOOTSTRAP_ADMIN_EMAIL, 150),
      displayName: clampStr(params.actor.name || 'Admin', 100),
      role: 'admin',
      linkedAccountId: id,
      ownerUid: params.ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'accounts', id), {
    id,
    workspaceId: WORKSPACE_ID,
    name,
    username: id,
    role: account.role,
    designation,
    ownerUid: params.ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'accountContacts', id), {
    accountId: id,
    workspaceId: WORKSPACE_ID,
    email,
    ownerUid: params.ownerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', salary.id), {
    id: salary.id,
    workspaceId: WORKSPACE_ID,
    employeeName: salary.employeeName,
    roleTitle: salary.roleTitle,
    linkedAccountId: id,
    initialSalary: salary.initialSalary,
    currentSalary: salary.currentSalary,
    isLocked: true,
    revisions: [],
    ownerUid: params.ownerUid,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Account Created',
    details: `Added ${account.role} account for ${name} (${designation}) with ₹${roundedSalary.toLocaleString('en-IN')} initial salary.`,
    reference: id,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/accounts/${id}`);
  }

  return { account, salary };
}

export async function createTransactionInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  accounts: AccountHolder[];
  existingTransactions: LedgerTransaction[];
  lockedMonths: string[];
  input: {
    date: string;
    accountId: string;
    type: LedgerEntryType;
    voucherType?: VoucherType;
    contraDirection?: 'bank_to_cash' | 'cash_to_bank';
    category: string;
    payee: string;
    amount: number;
    paymentMode: PaymentMode;
    description: string;
    isAdjustment?: boolean;
    gstRate?: GstRate;
    gstMode?: GstMode;
    isGstInclusive?: boolean;
    tdsRate?: number;
    invoiceNumber?: string;
    partyGstin?: string;
    billAttachmentName?: string;
  };
}): Promise<LedgerTransaction> {
  const rawDate = params.input.date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    throw new Error('Valid date (YYYY-MM-DD) is required.');
  }
  const monthKey = rawDate.slice(0, 7);
  if (params.lockedMonths.includes(monthKey)) {
    throw new Error(
      `Month ${monthKey} is locked for accounting close. Unlock the period or post in an open month.`,
    );
  }

  const account =
    params.accounts.find((a) => a.id === params.input.accountId) ??
    params.accounts.find((a) => a.id === params.actor.id) ??
    params.accounts[0];
  if (!account) {
    throw new Error('Target company account not found.');
  }

  const amount = round2(params.input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    throw new Error('Amount must be a positive number up to ₹10,00,00,000.');
  }

  const gstSplit = calculateGstBreakdown({
    amount,
    gstRate: params.input.gstRate ?? 0,
    gstMode: params.input.gstMode ?? 'cgst_sgst',
    isInclusive: params.input.isGstInclusive !== false,
    tdsRate: params.input.tdsRate ?? 0,
  });

  const voucherType = inferVoucherType({
    type: params.input.type,
    voucherType: params.input.voucherType,
    contraDirection: params.input.contraDirection,
  });
  const voucherNumber = generateVoucherNumber(voucherType, params.existingTransactions, rawDate);
  const coa = resolveCoaForCategory(params.input.category, params.input.type);

  const tx: LedgerTransaction = {
    id: `tx-${shortId()}`,
    date: rawDate,
    type: params.input.type,
    voucherType,
    voucherNumber,
    coaId: coa.id,
    coaName: coa.name,
    contraDirection: params.input.contraDirection,
    accountId: account.id,
    accountName: account.name,
    category: clampStr(params.input.category, 80, 'Office & Admin'),
    payee: clampStr(params.input.payee, 120, 'General Vendor'),
    description: clampStr(params.input.description, 240, 'Ledger Entry'),
    amount: gstSplit.totalAmount,
    baseAmount: gstSplit.baseAmount,
    gstRate: gstSplit.gstRate,
    gstMode: gstSplit.gstMode,
    gstAmount: gstSplit.gstAmount,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    tdsRate: gstSplit.tdsRate || undefined,
    tdsAmount: gstSplit.tdsAmount || undefined,
    invoiceNumber: params.input.invoiceNumber ? clampStr(params.input.invoiceNumber, 60) : undefined,
    partyGstin: params.input.partyGstin ? clampStr(params.input.partyGstin.toUpperCase(), 20) : undefined,
    billAttachmentName: params.input.billAttachmentName
      ? clampStr(params.input.billAttachmentName, 120)
      : undefined,
    paymentMode: PAYMENT_MODES.includes(params.input.paymentMode) ? params.input.paymentMode : 'UPI',
    isAdjustment: Boolean(params.input.isAdjustment),
    reconciled: params.input.paymentMode === 'Cash',
    createdAt: new Date().toISOString(),
    createdBy: params.actor.id,
  };
  tx.lines = deriveVoucherLines(tx, params.accounts);

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'workspaces', WORKSPACE_ID, 'transactions', tx.id),
    buildTransactionDoc(tx, params.ownerUid, true),
  );
  const audit = buildAuditDoc({
    actor: params.actor,
    action: `${voucherType} Voucher Posted`,
    details: `${voucherNumber} · ${tx.payee} · ₹${tx.amount.toLocaleString('en-IN')} (${tx.paymentMode})`,
    reference: voucherNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/transactions/${tx.id}`);
  }

  return tx;
}

export async function bulkCreateTransactionsInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  accounts: AccountHolder[];
  existingTransactions: LedgerTransaction[];
  lockedMonths: string[];
  rows: Array<{
    date: string;
    accountId: string;
    type: LedgerEntryType;
    paymentMode: PaymentMode;
    payee: string;
    category: string;
    amount: number;
    description: string;
  }>;
}): Promise<LedgerTransaction[]> {
  if (params.rows.length === 0) throw new Error('No rows provided to import.');
  if (params.rows.length > 500) throw new Error('Maximum 500 rows can be imported in a single upload.');

  const built: LedgerTransaction[] = [];
  for (let i = 0; i < params.rows.length; i += 1) {
    const row = params.rows[i];
    const rawDate = row.date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      throw new Error(`Row ${i + 1}: Valid date (YYYY-MM-DD) is required.`);
    }
    if (params.lockedMonths.includes(rawDate.slice(0, 7))) {
      throw new Error(`Row ${i + 1}: Month ${rawDate.slice(0, 7)} is locked.`);
    }
    const account = params.accounts.find((a) => a.id === row.accountId) ?? params.actor;
    const amount = round2(row.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error(`Row ${i + 1}: Amount must be greater than ₹0.`);
    }
    const voucherType = inferVoucherType({ type: row.type });
    const voucherNumber = generateVoucherNumber(
      voucherType,
      [...built, ...params.existingTransactions],
      rawDate,
    );
    const coa = resolveCoaForCategory(row.category, row.type);
    const tx: LedgerTransaction = {
      id: `tx-${shortId()}`,
      date: rawDate,
      type: row.type,
      voucherType,
      voucherNumber,
      coaId: coa.id,
      coaName: coa.name,
      accountId: account.id,
      accountName: account.name,
      category: clampStr(row.category, 80, 'Office & Admin'),
      payee: clampStr(row.payee, 120, 'General Vendor'),
      description: clampStr(row.description, 240, 'Excel Import'),
      amount,
      baseAmount: amount,
      gstRate: 0,
      gstMode: 'cgst_sgst',
      gstAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      paymentMode: PAYMENT_MODES.includes(row.paymentMode) ? row.paymentMode : 'UPI',
      isAdjustment: false,
      reconciled: row.paymentMode === 'Cash',
      createdAt: new Date().toISOString(),
      createdBy: params.actor.id,
    };
    tx.lines = deriveVoucherLines(tx, params.accounts);
    built.push(tx);
  }

  // Commit in chunks <= 400 ops per Firestore writeBatch
  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < built.length; i += CHUNK_SIZE) {
      const slice = built.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const tx of slice) {
        batch.set(
          doc(db, 'workspaces', WORKSPACE_ID, 'transactions', tx.id),
          buildTransactionDoc(tx, params.ownerUid, true),
        );
      }
      if (i === 0) {
        const audit = buildAuditDoc({
          actor: params.actor,
          action: 'Excel Bulk Import',
          details: `Imported ${built.length} accounting voucher(s) from spreadsheet.`,
          reference: built[0]?.voucherNumber,
          ownerUid: params.ownerUid,
        });
        batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/transactions`);
  }

  return built;
}

export async function toggleTransactionReconciledInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  tx: LedgerTransaction;
  reconciled: boolean;
}): Promise<LedgerTransaction> {
  if (params.tx.paymentMode === 'Cash') {
    throw new Error('Cash-in-Hand vouchers are settled immediately and do not require bank clearance.');
  }
  const reconciledDate = params.reconciled ? new Date().toISOString().slice(0, 10) : undefined;
  const updated: LedgerTransaction = {
    ...params.tx,
    reconciled: params.reconciled,
    reconciledDate,
  };

  const batch = writeBatch(db);
  const txUpdate: Record<string, unknown> = {
    reconciled: params.reconciled,
    reconciledDate: reconciledDate ?? '',
    updatedAt: serverTimestamp(),
  };
  batch.update(doc(db, 'workspaces', WORKSPACE_ID, 'transactions', params.tx.id), txUpdate);

  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Bank Reconciliation (BRS)',
    details: `Marked ${params.tx.voucherNumber ?? params.tx.id} (${params.tx.payee}) as ${
      params.reconciled ? 'Cleared in Bank' : 'Uncleared'
    }.`,
    reference: params.tx.voucherNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `workspaces/${WORKSPACE_ID}/transactions/${params.tx.id}`,
    );
  }
  return updated;
}

export async function deleteTransactionInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  tx: LedgerTransaction;
  lockedMonths: string[];
}): Promise<void> {
  const monthKey = params.tx.date.slice(0, 7);
  if (params.lockedMonths.includes(monthKey)) {
    throw new Error(
      `Cannot delete ${params.tx.voucherNumber ?? params.tx.id}: month ${monthKey} is locked.`,
    );
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'workspaces', WORKSPACE_ID, 'transactions', params.tx.id));
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Voucher Deleted',
    details: `Deleted ${params.tx.voucherNumber ?? params.tx.type.toUpperCase()} for ${
      params.tx.payee
    } (₹${params.tx.amount.toLocaleString('en-IN')}).`,
    reference: params.tx.voucherNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `workspaces/${WORKSPACE_ID}/transactions/${params.tx.id}`,
    );
  }
}

export async function createBillInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  input: {
    kind: 'vendor_bill' | 'client_invoice';
    date: string;
    dueDate: string;
    partyName: string;
    partyGstin?: string;
    invoiceNumber: string;
    category: string;
    amount: number;
    gstRate: GstRate;
    isGstInclusive: boolean;
    notes?: string;
    attachmentName?: string;
  };
}): Promise<BillRecord> {
  const breakdown = calculateGstBreakdown({
    amount: params.input.amount,
    gstRate: params.input.gstRate,
    gstMode: 'cgst_sgst',
    isInclusive: params.input.isGstInclusive,
  });
  const nowIso = new Date().toISOString();
  const bill: BillRecord = {
    id: `bill-${shortId()}`,
    kind: params.input.kind,
    date: clampStr(params.input.date, 10),
    dueDate: clampStr(params.input.dueDate, 10),
    partyName: clampStr(params.input.partyName, 120),
    partyGstin: params.input.partyGstin ? clampStr(params.input.partyGstin.toUpperCase(), 20) : undefined,
    invoiceNumber: clampStr(params.input.invoiceNumber, 60),
    category: clampStr(params.input.category, 80),
    baseAmount: breakdown.baseAmount,
    gstRate: breakdown.gstRate,
    gstAmount: breakdown.gstAmount,
    totalAmount: breakdown.totalAmount,
    paidAmount: 0,
    status: computeBillStatus(breakdown.totalAmount, 0, params.input.dueDate),
    notes: params.input.notes ? clampStr(params.input.notes, 240) : undefined,
    attachmentName: params.input.attachmentName ? clampStr(params.input.attachmentName, 120) : undefined,
    createdAt: nowIso,
    createdBy: params.actor.id,
  };

  const billDoc: Record<string, unknown> = {
    id: bill.id,
    workspaceId: WORKSPACE_ID,
    kind: bill.kind,
    date: bill.date,
    dueDate: bill.dueDate,
    partyName: bill.partyName,
    invoiceNumber: bill.invoiceNumber,
    category: bill.category,
    baseAmount: bill.baseAmount,
    gstRate: bill.gstRate,
    gstAmount: bill.gstAmount,
    totalAmount: bill.totalAmount,
    paidAmount: 0,
    status: bill.status,
    createdBy: bill.createdBy,
    ownerUid: params.ownerUid,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (bill.partyGstin) billDoc.partyGstin = bill.partyGstin;
  if (bill.notes) billDoc.notes = bill.notes;
  if (bill.attachmentName) billDoc.attachmentName = bill.attachmentName;

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'bills', bill.id), billDoc);
  const audit = buildAuditDoc({
    actor: params.actor,
    action: bill.kind === 'client_invoice' ? 'Client Invoice Created' : 'Vendor Bill Logged',
    details: `${bill.invoiceNumber} · ${bill.partyName} · Total ₹${bill.totalAmount.toLocaleString('en-IN')}`,
    reference: bill.invoiceNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/bills/${bill.id}`);
  }
  return bill;
}

export async function payBillInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  accounts: AccountHolder[];
  existingTransactions: LedgerTransaction[];
  lockedMonths: string[];
  bill: BillRecord;
  amount: number;
  date: string;
  paymentMode: PaymentMode;
}): Promise<{ bill: BillRecord; transaction: LedgerTransaction }> {
  const remaining = round2(params.bill.totalAmount - params.bill.paidAmount);
  if (remaining <= 0.01) {
    throw new Error('This bill/invoice is already fully Paid.');
  }
  const payAmount = round2(params.amount);
  if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > remaining + 0.01) {
    throw new Error(`Payment amount must be between ₹1 and ₹${remaining.toLocaleString('en-IN')}.`);
  }
  const monthKey = params.date.slice(0, 7);
  if (params.lockedMonths.includes(monthKey)) {
    throw new Error(`Month ${monthKey} is locked for accounting close.`);
  }

  const isClientInvoice = params.bill.kind === 'client_invoice';
  const proportion = params.bill.totalAmount > 0 ? Math.min(1, payAmount / params.bill.totalAmount) : 1;
  const gstSplit = calculateGstBreakdown({
    amount: payAmount,
    gstRate: params.bill.gstRate,
    gstMode: 'cgst_sgst',
    isInclusive: true,
  });
  const type: LedgerEntryType = isClientInvoice ? 'revenue' : 'expense';
  const voucherType: VoucherType = isClientInvoice ? 'Receipt' : 'Payment';
  const voucherNumber = generateVoucherNumber(voucherType, params.existingTransactions, params.date);
  const coa = resolveCoaForCategory(params.bill.category, type);

  const tx: LedgerTransaction = {
    id: `tx-${shortId()}`,
    date: clampStr(params.date, 10),
    type,
    voucherType,
    voucherNumber,
    coaId: coa.id,
    coaName: coa.name,
    accountId: params.actor.id,
    accountName: params.actor.name,
    category: params.bill.category,
    payee: params.bill.partyName,
    description: clampStr(
      `${isClientInvoice ? 'Invoice receipt' : 'Bill payment'} against ${params.bill.invoiceNumber} (${Math.round(
        proportion * 100,
      )}%)`,
      240,
    ),
    amount: gstSplit.totalAmount,
    baseAmount: gstSplit.baseAmount,
    gstRate: gstSplit.gstRate,
    gstMode: gstSplit.gstMode,
    gstAmount: gstSplit.gstAmount,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    invoiceNumber: params.bill.invoiceNumber,
    partyGstin: params.bill.partyGstin,
    paymentMode: params.paymentMode,
    isAdjustment: false,
    reconciled: params.paymentMode === 'Cash',
    createdAt: new Date().toISOString(),
    createdBy: params.actor.id,
  };
  tx.lines = deriveVoucherLines(tx, params.accounts);

  const nextPaid = Math.min(params.bill.totalAmount, round2(params.bill.paidAmount + payAmount));
  const nextStatus = computeBillStatus(params.bill.totalAmount, nextPaid, params.bill.dueDate);
  const updatedBill: BillRecord = {
    ...params.bill,
    paidAmount: nextPaid,
    status: nextStatus,
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', WORKSPACE_ID, 'bills', params.bill.id), {
    paidAmount: nextPaid,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'workspaces', WORKSPACE_ID, 'transactions', tx.id),
    buildTransactionDoc(tx, params.ownerUid, true),
  );
  const audit = buildAuditDoc({
    actor: params.actor,
    action: isClientInvoice ? 'Invoice Receipt Posted' : 'Vendor Bill Paid',
    details: `${voucherNumber} · ${params.bill.invoiceNumber} (${params.bill.partyName}) · ₹${payAmount.toLocaleString(
      'en-IN',
    )} via ${params.paymentMode}`,
    reference: voucherNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/bills/${params.bill.id}`);
  }
  return { bill: updatedBill, transaction: tx };
}

export async function deleteBillInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  bill: BillRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'workspaces', WORKSPACE_ID, 'bills', params.bill.id));
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Bill Removed',
    details: `Removed ${params.bill.invoiceNumber} (${params.bill.partyName}).`,
    reference: params.bill.invoiceNumber,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workspaces/${WORKSPACE_ID}/bills/${params.bill.id}`);
  }
}

export async function createSalaryInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  existingSalaries: SalaryRecord[];
  employeeName: string;
  roleTitle: string;
  initialSalary: number;
}): Promise<SalaryRecord> {
  const employeeName = clampStr(params.employeeName, 80);
  const roleTitle = clampStr(params.roleTitle, 100);
  const duplicate = params.existingSalaries.find(
    (s) => s.employeeName.toLowerCase() === employeeName.toLowerCase(),
  );
  if (duplicate) {
    throw new Error(
      `${duplicate.employeeName}'s salary is already locked. Use "Upgrade / Revise Salary (+/-)" instead.`,
    );
  }
  const rounded = round2(Math.max(0, params.initialSalary));
  const nowIso = new Date().toISOString();
  const record: SalaryRecord = {
    id: `sal-${shortId()}`,
    employeeName,
    roleTitle,
    initialSalary: rounded,
    currentSalary: rounded,
    isLocked: true,
    createdAt: nowIso,
    revisions: [],
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', record.id), {
    id: record.id,
    workspaceId: WORKSPACE_ID,
    employeeName: record.employeeName,
    roleTitle: record.roleTitle,
    initialSalary: record.initialSalary,
    currentSalary: record.currentSalary,
    isLocked: true,
    revisions: [],
    ownerUid: params.ownerUid,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Salary Locked',
    details: `Set and locked monthly salary for ${employeeName} (${roleTitle}) at ₹${rounded.toLocaleString('en-IN')}.`,
    reference: record.id,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/salaries/${record.id}`);
  }
  return record;
}

export async function reviseSalaryInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  target: SalaryRecord;
  direction: 'increment' | 'decrement';
  amount: number;
  effectiveDate: string;
  reason: string;
}): Promise<SalaryRecord> {
  const signedDelta =
    params.direction === 'decrement' ? -round2(params.amount) : round2(params.amount);
  if (params.target.currentSalary + signedDelta < 0) {
    throw new Error('Revised monthly salary cannot drop below ₹0.');
  }
  const revision: SalaryRevision = {
    id: `rev-${shortId()}`,
    direction: params.direction,
    deltaAmount: signedDelta,
    previousSalary: params.target.currentSalary,
    newSalary: computeCurrentSalary(params.target.initialSalary, [
      ...params.target.revisions,
      { deltaAmount: signedDelta },
    ]),
    effectiveDate: clampStr(params.effectiveDate, 10),
    reason: clampStr(params.reason, 160),
    createdAt: new Date().toISOString(),
    createdBy: params.actor.id,
  };
  const nextRevisions = [revision, ...params.target.revisions].slice(0, 100);
  const nextCurrent = computeCurrentSalary(params.target.initialSalary, nextRevisions);
  const updated: SalaryRecord = {
    ...params.target,
    currentSalary: nextCurrent,
    revisions: nextRevisions,
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', params.target.id), {
    currentSalary: nextCurrent,
    revisions: nextRevisions,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Salary Revised',
    details: `Revised ${params.target.employeeName} by ${signedDelta >= 0 ? '+' : ''}₹${signedDelta.toLocaleString(
      'en-IN',
    )} to ₹${nextCurrent.toLocaleString('en-IN')} (${revision.reason}).`,
    reference: params.target.id,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `workspaces/${WORKSPACE_ID}/salaries/${params.target.id}`,
    );
  }
  return updated;
}

export async function updateOpeningBalanceInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  openingBalance: number;
}): Promise<number> {
  const nextBalance = round2(Math.max(0, params.openingBalance));
  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', WORKSPACE_ID), {
    openingBalance: nextBalance,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Opening Balance Updated',
    details: `Set opening Bank/Capital balance to ₹${nextBalance.toLocaleString('en-IN')}.`,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaces/${WORKSPACE_ID}`);
  }
  return nextBalance;
}

export async function toggleMonthLockInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  currentLockedMonths: string[];
  month: string;
  locked: boolean;
}): Promise<string[]> {
  if (!/^\d{4}-\d{2}$/.test(params.month)) {
    throw new Error('Month must be in YYYY-MM format (e.g. 2026-12).');
  }
  const nextSet = new Set(params.currentLockedMonths);
  if (params.locked) nextSet.add(params.month);
  else nextSet.delete(params.month);
  const nextLocked = Array.from(nextSet).sort().reverse().slice(0, 120);

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', WORKSPACE_ID), {
    lockedMonths: nextLocked,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditDoc({
    actor: params.actor,
    action: params.locked ? 'Month Locked' : 'Month Unlocked',
    details: `${params.locked ? 'Locked' : 'Re-opened'} accounting period ${params.month}.`,
    reference: params.month,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaces/${WORKSPACE_ID}`);
  }
  return nextLocked;
}

export async function resetWorkspaceLedgerInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  transactions: LedgerTransaction[];
  bills: BillRecord[];
  salaries: SalaryRecord[];
}): Promise<void> {
  try {
    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    ops.push((b) =>
      b.update(doc(db, 'workspaces', WORKSPACE_ID), {
        openingBalance: 0,
        lockedMonths: [],
        seeded: true,
        updatedAt: serverTimestamp(),
      }),
    );

    for (const tx of params.transactions) {
      ops.push((b) => b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'transactions', tx.id)));
    }
    for (const bill of params.bills) {
      ops.push((b) => b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'bills', bill.id)));
    }
    for (const sal of params.salaries) {
      if (sal.linkedAccountId && sal.initialSalary === 0 && (sal.currentSalary !== 0 || sal.revisions.length > 0)) {
        ops.push((b) =>
          b.update(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', sal.id), {
            currentSalary: 0,
            revisions: [],
            updatedAt: serverTimestamp(),
          }),
        );
      } else if (!sal.linkedAccountId) {
        ops.push((b) => b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', sal.id)));
      }
    }

    const audit = buildAuditDoc({
      actor: params.actor,
      action: 'Ledger Reset',
      details: 'Cleared vouchers/bills and reset balances to ₹0.',
      ownerUid: params.ownerUid,
    });
    ops.push((b) => b.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data));

    for (let i = 0; i < ops.length; i += 350) {
      const batch = writeBatch(db);
      for (const fn of ops.slice(i, i + 350)) fn(batch);
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}`);
  }
}

export async function applyAiActionsToDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  current: {
    accounts: AccountHolder[];
    openingBalance: number;
    transactions: LedgerTransaction[];
    salaries: SalaryRecord[];
    lockedMonths: string[];
  };
  actions: AiAction[];
  auditActionLabel: string;
}): Promise<{ applied: AppliedAiActionResult[]; warnings: string[] }> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const exec = applyAiActions(params.current, params.actions, params.actor, todayIso);

  const oldAccIds = new Set(params.current.accounts.map((a) => a.id));
  const oldTxIds = new Set(params.current.transactions.map((t) => t.id));
  const nextTxIds = new Set(exec.nextStore.transactions.map((t) => t.id));
  const oldSalById = new Map(params.current.salaries.map((s) => [s.id, s]));

  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

  // 1. New accounts
  for (const acc of exec.nextStore.accounts) {
    if (!oldAccIds.has(acc.id)) {
      ops.push((b) =>
        b.set(doc(db, 'workspaces', WORKSPACE_ID, 'accounts', acc.id), {
          id: acc.id,
          workspaceId: WORKSPACE_ID,
          name: clampStr(acc.name, 60),
          username: sanitizeId(acc.username, 'acc'),
          role: acc.role === 'admin' ? 'admin' : 'member',
          designation: clampStr(acc.designation, 80),
          ownerUid: params.ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      ops.push((b) =>
        b.set(doc(db, 'workspaces', WORKSPACE_ID, 'accountContacts', acc.id), {
          accountId: acc.id,
          workspaceId: WORKSPACE_ID,
          email: clampStr(acc.email, 150),
          ownerUid: params.ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  }

  // 2. Opening balance update
  if (exec.nextStore.openingBalance !== params.current.openingBalance) {
    ops.push((b) =>
      b.update(doc(db, 'workspaces', WORKSPACE_ID), {
        openingBalance: exec.nextStore.openingBalance,
        updatedAt: serverTimestamp(),
      }),
    );
  }

  // 3. New & deleted transactions
  for (const tx of exec.nextStore.transactions) {
    if (!oldTxIds.has(tx.id)) {
      ops.push((b) =>
        b.set(
          doc(db, 'workspaces', WORKSPACE_ID, 'transactions', tx.id),
          buildTransactionDoc(tx, params.ownerUid, true),
        ),
      );
    }
  }
  for (const oldTx of params.current.transactions) {
    if (!nextTxIds.has(oldTx.id)) {
      ops.push((b) => b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'transactions', oldTx.id)));
    }
  }

  // 4. New & revised salaries
  for (const sal of exec.nextStore.salaries) {
    const prev = oldSalById.get(sal.id);
    if (!prev) {
      const data: Record<string, unknown> = {
        id: sal.id,
        workspaceId: WORKSPACE_ID,
        employeeName: clampStr(sal.employeeName, 80),
        roleTitle: clampStr(sal.roleTitle, 100),
        initialSalary: round2(sal.initialSalary),
        currentSalary: round2(sal.currentSalary),
        isLocked: true,
        revisions: [],
        ownerUid: params.ownerUid,
        createdAtIso: clampStr(sal.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (sal.linkedAccountId) data.linkedAccountId = sanitizeId(sal.linkedAccountId, 'acc');
      ops.push((b) => b.set(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', sal.id), data));
    } else if (sal.revisions.length > prev.revisions.length) {
      ops.push((b) =>
        b.update(doc(db, 'workspaces', WORKSPACE_ID, 'salaries', sal.id), {
          currentSalary: round2(sal.currentSalary),
          revisions: sal.revisions.slice(0, 100),
          updatedAt: serverTimestamp(),
        }),
      );
    }
  }

  // 5. Audit log
  if (exec.applied.length > 0) {
    const audit = buildAuditDoc({
      actor: params.actor,
      action: params.auditActionLabel,
      details: exec.applied
        .slice(0, 4)
        .map((a) => a.summary)
        .join(' | '),
      ownerUid: params.ownerUid,
    });
    ops.push((b) => b.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data));
  }

  if (ops.length > 0) {
    try {
      for (let i = 0; i < ops.length; i += 350) {
        const batch = writeBatch(db);
        for (const fn of ops.slice(i, i + 350)) fn(batch);
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}`);
    }
  }

  return { applied: exec.applied, warnings: exec.warnings };
}

export async function listWorkspaceInvitesFromDb(): Promise<WorkspaceInviteRecord[]> {
  const path = `workspaces/${WORKSPACE_ID}/invites`;
  try {
    const q = query(
      collection(db, 'workspaces', WORKSPACE_ID, 'invites'),
      where('workspaceId', '==', WORKSPACE_ID),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WorkspaceInviteRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createWorkspaceInviteInDb(params: {
  ownerUid: string;
  actor: AccountHolder;
  email: string;
  role: AccountRole;
  linkedAccountId: string;
}): Promise<WorkspaceInviteRecord> {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Provide a valid Google email address.');
  }
  const id = `inv-${shortId()}`;
  const record: WorkspaceInviteRecord = {
    id,
    workspaceId: WORKSPACE_ID,
    email: clampStr(email, 150),
    role: params.role === 'admin' ? 'admin' : 'member',
    linkedAccountId: sanitizeId(params.linkedAccountId, 'rahul'),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'invites', id), {
    ...record,
    ownerUid: params.ownerUid,
    createdAt: serverTimestamp(),
  });
  const audit = buildAuditDoc({
    actor: params.actor,
    action: 'Team Invite Added',
    details: `Authorized Google account ${email} as ${record.role}.`,
    reference: email,
    ownerUid: params.ownerUid,
  });
  batch.set(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/invites/${id}`);
  }
  return record;
}

export async function deleteWorkspaceInviteInDb(inviteId: string): Promise<void> {
  const path = `workspaces/${WORKSPACE_ID}/invites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', WORKSPACE_ID, 'invites', inviteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listAccountContactsFromDb(): Promise<Record<string, string>> {
  const path = `workspaces/${WORKSPACE_ID}/accountContacts`;
  try {
    const q = query(
      collection(db, 'workspaces', WORKSPACE_ID, 'accountContacts'),
      where('workspaceId', '==', WORKSPACE_ID),
      limit(100),
    );
    const snap = await getDocs(q);
    const map: Record<string, string> = {};
    for (const d of snap.docs) {
      const data = d.data() as { accountId?: string; email?: string };
      if (data.accountId && data.email) map[data.accountId] = data.email;
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
