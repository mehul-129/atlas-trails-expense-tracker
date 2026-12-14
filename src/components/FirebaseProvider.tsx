import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase.ts';
import {
  ensureWorkspaceAccess,
  initializeDefaultWorkspaceInDb,
  listAccountContactsFromDb,
  saveActiveAccountPreference,
  wipeAllDatabaseInfoInDb,
  WORKSPACE_ID,
  type WorkspaceAccessResult,
} from '../lib/firestoreStore.ts';
import { FIXED_ACCOUNT_HOLDERS } from '../lib/seedData.ts';
import type {
  AccountHolder,
  AuditLogEntry,
  BillRecord,
  LedgerTransaction,
  SalaryRecord,
} from '../lib/types.ts';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  accessLoading: boolean;
  access: WorkspaceAccessResult | null;
  authError: string | null;
  dataLoading: boolean;
  workspaceExists: boolean;
  accounts: AccountHolder[];
  openingBalance: number;
  lockedMonths: string[];
  transactions: LedgerTransaction[];
  bills: BillRecord[];
  salaries: SalaryRecord[];
  auditLogs: AuditLogEntry[];
  activeAccountId: string;
  setActiveAccountId: (accountId: string) => void;
  signInWithGoogle: () => Promise<void>;
  signInAsGuest: () => Promise<void>;
  signOutUser: () => Promise<void>;
  wipeAllDatabaseData: () => Promise<number>;
  restoreDefaultWorkspace: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const FIXED_ORDER = new Map(FIXED_ACCOUNT_HOLDERS.map((a, idx) => [a.id, idx]));

function sortAccounts(list: AccountHolder[]): AccountHolder[] {
  return [...list].sort((a, b) => {
    const ia = FIXED_ORDER.get(a.id);
    const ib = FIXED_ORDER.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [access, setAccess] = useState<WorkspaceAccessResult | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dataLoading, setDataLoading] = useState(true);
  const [workspaceExists, setWorkspaceExists] = useState(false);
  const [rawAccounts, setRawAccounts] = useState<AccountHolder[]>([]);
  const [contactEmails, setContactEmails] = useState<Record<string, string>>({});
  const [openingBalance, setOpeningBalance] = useState<number>(0);
  const [lockedMonths, setLockedMonths] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [salaries, setSalaries] = useState<SalaryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [activeAccountIdState, setActiveAccountIdState] = useState<string>('nitin');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setAccess(null);
        setAccessLoading(false);
        setAuthReady(true);
        return;
      }

      setAccessLoading(true);
      try {
        if (!user.isAnonymous) {
          void testConnection();
        }
        const result = await ensureWorkspaceAccess(user);
        setAccess(result);
        setActiveAccountIdState(result.activeAccountId || result.linkedAccountId || 'nitin');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to verify Atlas Trails workspace access.';
        setAuthError(msg);
        setAccess({
          authorized: false,
          workspaceRole: 'member',
          linkedAccountId: 'rahul',
          userEmail: user.email ?? '',
          activeAccountId: 'rahul',
          reason: 'Workspace verification encountered a permission or network issue.',
        });
      } finally {
        setAccessLoading(false);
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const uid = firebaseUser?.uid ?? null;
  const authorized = Boolean(access?.authorized);
  const isWorkspaceAdmin = access?.workspaceRole === 'admin';

  // Fetch isolated contact emails for workspace admins when workspace exists
  useEffect(() => {
    if (!authReady || !uid || !authorized || !isWorkspaceAdmin || !workspaceExists) {
      setContactEmails({});
      return;
    }
    let cancelled = false;
    listAccountContactsFromDb()
      .then((map) => {
        if (!cancelled) setContactEmails(map);
      })
      .catch(() => {
        // non-fatal for display
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, authorized, isWorkspaceAdmin, workspaceExists, rawAccounts.length]);

  // Step 1: Listen to root workspace document first so empty/wiped DBs never query missing subcollections
  useEffect(() => {
    if (!authReady || !uid || !authorized) {
      setWorkspaceExists(false);
      setRawAccounts([]);
      setOpeningBalance(0);
      setLockedMonths([]);
      setTransactions([]);
      setBills([]);
      setSalaries([]);
      setAuditLogs([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const wsPath = `workspaces/${WORKSPACE_ID}`;
    const unsubWs = onSnapshot(
      doc(db, 'workspaces', WORKSPACE_ID),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as { openingBalance?: number; lockedMonths?: string[] };
          setWorkspaceExists(true);
          setOpeningBalance(typeof d.openingBalance === 'number' ? d.openingBalance : 0);
          setLockedMonths(Array.isArray(d.lockedMonths) ? d.lockedMonths : []);
        } else {
          setWorkspaceExists(false);
          setOpeningBalance(0);
          setLockedMonths([]);
          setRawAccounts([]);
          setTransactions([]);
          setBills([]);
          setSalaries([]);
          setAuditLogs([]);
          setDataLoading(false);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, wsPath),
    );

    return () => {
      unsubWs();
    };
  }, [authReady, uid, authorized]);

  // Step 2: Bounded real-time subcollection listeners (only while workspace exists)
  useEffect(() => {
    if (!authReady || !uid || !authorized || !workspaceExists) {
      return;
    }

    setDataLoading(true);
    let readyCount = 0;
    const markReady = () => {
      readyCount += 1;
      if (readyCount >= 5) {
        setDataLoading(false);
      }
    };

    const accPath = `workspaces/${WORKSPACE_ID}/accounts`;
    const unsubAcc = onSnapshot(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'accounts'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(100),
      ),
      (snap) => {
        const list: AccountHolder[] = snap.docs.map((d) => {
          const data = d.data() as {
            id: string;
            name: string;
            username: string;
            role: 'admin' | 'member';
            designation: string;
          };
          return {
            id: data.id || d.id,
            name: data.name,
            username: data.username,
            email: '',
            role: data.role === 'admin' ? 'admin' : 'member',
            designation: data.designation,
          };
        });
        setRawAccounts(sortAccounts(list));
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, accPath),
    );

    const txPath = `workspaces/${WORKSPACE_ID}/transactions`;
    const unsubTx = onSnapshot(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'transactions'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(500),
      ),
      (snap) => {
        const list: LedgerTransaction[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as unknown as LedgerTransaction),
            id: String(data.id ?? d.id),
            createdAt:
              typeof data.createdAtIso === 'string' && data.createdAtIso
                ? data.createdAtIso
                : new Date().toISOString(),
            reconciledDate:
              typeof data.reconciledDate === 'string' && data.reconciledDate
                ? data.reconciledDate
                : undefined,
          };
        });
        list.sort((a, b) =>
          a.date !== b.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt),
        );
        setTransactions(list);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, txPath),
    );

    const billPath = `workspaces/${WORKSPACE_ID}/bills`;
    const unsubBills = onSnapshot(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'bills'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(200),
      ),
      (snap) => {
        const list: BillRecord[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as unknown as BillRecord),
            id: String(data.id ?? d.id),
            createdAt:
              typeof data.createdAtIso === 'string' && data.createdAtIso
                ? data.createdAtIso
                : new Date().toISOString(),
          };
        });
        list.sort((a, b) =>
          a.date !== b.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt),
        );
        setBills(list);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, billPath),
    );

    const salPath = `workspaces/${WORKSPACE_ID}/salaries`;
    const unsubSal = onSnapshot(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'salaries'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(100),
      ),
      (snap) => {
        const list: SalaryRecord[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as unknown as SalaryRecord),
            id: String(data.id ?? d.id),
            revisions: Array.isArray(data.revisions) ? data.revisions : [],
            createdAt:
              typeof data.createdAtIso === 'string' && data.createdAtIso
                ? data.createdAtIso
                : new Date().toISOString(),
          };
        });
        list.sort((a, b) => {
          const ia = a.linkedAccountId ? FIXED_ORDER.get(a.linkedAccountId) : undefined;
          const ib = b.linkedAccountId ? FIXED_ORDER.get(b.linkedAccountId) : undefined;
          if (ia !== undefined && ib !== undefined) return ia - ib;
          if (ia !== undefined) return -1;
          if (ib !== undefined) return 1;
          return a.employeeName.localeCompare(b.employeeName);
        });
        setSalaries(list);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, salPath),
    );

    const auditPath = `workspaces/${WORKSPACE_ID}/auditLogs`;
    const unsubAudit = onSnapshot(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs'),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(200),
      ),
      (snap) => {
        const list: AuditLogEntry[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id ?? d.id),
            timestamp: String(data.timestamp ?? new Date().toISOString()),
            actorId: String(data.actorId ?? ''),
            actorName: String(data.actorName ?? ''),
            action: String(data.action ?? ''),
            details: String(data.details ?? ''),
            reference: typeof data.reference === 'string' && data.reference ? data.reference : undefined,
          };
        });
        list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        setAuditLogs(list);
        markReady();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, auditPath),
    );

    return () => {
      unsubAcc();
      unsubTx();
      unsubBills();
      unsubSal();
      unsubAudit();
    };
  }, [authReady, uid, authorized, workspaceExists]);

  const accounts = React.useMemo(
    () =>
      rawAccounts.map((acc) => ({
        ...acc,
        email: contactEmails[acc.id] || acc.email || '',
      })),
    [rawAccounts, contactEmails],
  );

  const setActiveAccountId = useCallback(
    (nextId: string) => {
      if (!access?.authorized) return;
      if (access.workspaceRole !== 'admin') return;
      setActiveAccountIdState(nextId);
      if (firebaseUser && !firebaseUser.isAnonymous) {
        void saveActiveAccountPreference(firebaseUser.uid, nextId);
      }
    },
    [access, firebaseUser],
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google sign-in popup was closed before finishing.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
      }
    }
  }, []);

  const signInAsGuest = useCallback(async () => {
    setAuthError(null);
    try {
      await signInAnonymously(auth);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAuthError(
          'Guest sign-in requires enabling Anonymous authentication in Firebase Console (Authentication → Sign-in method → Anonymous).',
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Guest sign-in failed. Please try again.');
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const wipeAllDatabaseData = useCallback(async () => {
    const deletedCount = await wipeAllDatabaseInfoInDb();
    setWorkspaceExists(false);
    setRawAccounts([]);
    setContactEmails({});
    setOpeningBalance(0);
    setLockedMonths([]);
    setTransactions([]);
    setBills([]);
    setSalaries([]);
    setAuditLogs([]);
    return deletedCount;
  }, []);

  const restoreDefaultWorkspace = useCallback(async () => {
    if (!firebaseUser) return;
    await initializeDefaultWorkspaceInDb(firebaseUser);
    const nextAccess = await ensureWorkspaceAccess(firebaseUser);
    setAccess(nextAccess);
  }, [firebaseUser]);

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        firebaseUser,
        accessLoading,
        access,
        authError,
        dataLoading,
        workspaceExists,
        accounts,
        openingBalance,
        lockedMonths,
        transactions,
        bills,
        salaries,
        auditLogs,
        activeAccountId:
          access?.workspaceRole === 'admin'
            ? activeAccountIdState
            : access?.linkedAccountId ?? activeAccountIdState,
        setActiveAccountId,
        signInWithGoogle,
        signInAsGuest,
        signOutUser,
        wipeAllDatabaseData,
        restoreDefaultWorkspace,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebaseWorkspace(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseWorkspace must be used inside FirebaseProvider.');
  }
  return ctx;
}
