import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, testConnection } from '../firebase.ts';
import {
  ensureDefaultWorkspaceInDb,
  getSavedActiveAccountId,
  initializeDefaultWorkspaceInDb,
  listAccountContactsFromDb,
  saveActiveAccountPreference,
  wipeAllDatabaseInfoInDb,
  WORKSPACE_ID,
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
  ready: boolean;
  initError: string | null;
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
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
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
  const [activeAccountIdState, setActiveAccountIdState] = useState<string>(() =>
    getSavedActiveAccountId(),
  );

  useEffect(() => {
    let cancelled = false;
    void testConnection();
    ensureDefaultWorkspaceInDb()
      .then(() => {
        if (!cancelled) {
          setInitError(null);
          setReady(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setInitError(
            err instanceof Error ? err.message : 'Unable to connect to Cloud Firestore.',
          );
          setReady(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch contact emails when workspace exists
  useEffect(() => {
    if (!ready || !workspaceExists) {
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
  }, [ready, workspaceExists, rawAccounts.length]);

  // Step 1: Listen to root workspace document first so empty/wiped DBs never query missing subcollections
  useEffect(() => {
    if (!ready) {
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
  }, [ready]);

  // Step 2: Bounded real-time subcollection listeners (only while workspace exists)
  useEffect(() => {
    if (!ready || !workspaceExists) {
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
          };
          return {
            id: data.id || d.id,
            name: data.name,
            username: data.username,
            email: '',
            role: data.role === 'admin' ? 'admin' : 'member',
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
            reference:
              typeof data.reference === 'string' && data.reference ? data.reference : undefined,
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
  }, [ready, workspaceExists]);

  const accounts = React.useMemo(
    () =>
      rawAccounts.map((acc) => ({
        ...acc,
        email: contactEmails[acc.id] || acc.email || '',
      })),
    [rawAccounts, contactEmails],
  );

  const setActiveAccountId = useCallback((nextId: string) => {
    setActiveAccountIdState(nextId);
    saveActiveAccountPreference(nextId);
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
    await initializeDefaultWorkspaceInDb();
    setWorkspaceExists(true);
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        ready,
        initError,
        dataLoading,
        workspaceExists,
        accounts,
        openingBalance,
        lockedMonths,
        transactions,
        bills,
        salaries,
        auditLogs,
        activeAccountId: activeAccountIdState,
        setActiveAccountId,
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
