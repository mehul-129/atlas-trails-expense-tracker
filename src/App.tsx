import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Compass,
  CreditCard,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  Plus,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  WalletCards,
} from 'lucide-react';
import { AccountLedgersView } from './components/AccountLedgersView.tsx';
import { AddAccountModal } from './components/AddAccountModal.tsx';
import { EntryModal } from './components/EntryModal.tsx';
import { ExcelSyncView } from './components/ExcelSyncView.tsx';
import { ExecutiveSummaryView } from './components/ExecutiveSummaryView.tsx';
import { PaymentModesView } from './components/PaymentModesView.tsx';
import { SalaryManagementView } from './components/SalaryManagementView.tsx';
import { SecurityModal } from './components/SecurityModal.tsx';
import { SmartAiView } from './components/SmartAiView.tsx';
import type { AtlasStoreSnapshot } from './lib/aiActions.ts';
import { exportAllDataToExcel } from './lib/excel.ts';
import {
  computeAccountLedgerSummaries,
  computeCompanyCashSummary,
  computePeriodMetrics,
} from './lib/finance.ts';
import { FIXED_ACCOUNT_HOLDERS } from './lib/seedData.ts';
import type {
  AccountHolder,
  LedgerEntryType,
  LedgerTransaction,
  SalaryRecord,
} from './lib/types.ts';

type ActiveTab = 'executive' | 'ledgers' | 'modes' | 'salary' | 'excel' | 'ai';

const LOCAL_BACKUP_KEY = 'atlas_trails_accounting_snapshot_v2';

interface NavItem {
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'executive', label: 'Executive Dashboard', shortLabel: 'Summary', icon: LayoutDashboard },
  { id: 'ledgers', label: 'Account Ledgers', shortLabel: 'Ledgers', icon: Users },
  { id: 'modes', label: 'Expense & Payment Modes', shortLabel: 'Modes', icon: CreditCard },
  { id: 'salary', label: 'Salary & Payroll', shortLabel: 'Payroll', icon: WalletCards },
  { id: 'excel', label: 'Excel Upload & Backup', shortLabel: 'Excel', icon: FileSpreadsheet },
  { id: 'ai', label: 'Smart AI Copilot', shortLabel: 'Smart AI', icon: Sparkles },
];

export default function App() {
  const [accounts, setAccounts] = useState<AccountHolder[]>(FIXED_ACCOUNT_HOLDERS);
  const [activeAccountId, setActiveAccountId] = useState<string>('nitin');

  // Core accounting state
  const [openingBalance, setOpeningBalance] = useState<number>(0);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [salaries, setSalaries] = useState<SalaryRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [appError, setAppError] = useState<string | null>(null);

  // Navigation & modal states
  const [activeTab, setActiveTab] = useState<ActiveTab>('executive');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [entryModalState, setEntryModalState] = useState<{
    open: boolean;
    accountId?: string;
    type?: LedgerEntryType;
    isAdjustmentMode?: boolean;
  }>({ open: false });
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [addAccountModalOpen, setAddAccountModalOpen] = useState(false);

  const currentUser = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) ?? accounts[0] ?? FIXED_ACCOUNT_HOLDERS[0],
    [accounts, activeAccountId],
  );

  const fetchAccountingData = useCallback(async () => {
    setDataLoading(true);
    setAppError(null);
    try {
      const res = await fetch('/api/accounting');
      const data = await res.json();
      if (!res.ok) {
        setAppError(data.error ?? 'Failed to load company accounting data.');
        return;
      }
      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        setAccounts(data.accounts);
      }
      setOpeningBalance(typeof data.openingBalance === 'number' ? data.openingBalance : 0);
      setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      setSalaries(Array.isArray(data.salaries) ? data.salaries : []);
    } catch {
      try {
        const cached = localStorage.getItem(LOCAL_BACKUP_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as {
            accounts?: AccountHolder[];
            openingBalance?: number;
            transactions?: LedgerTransaction[];
            salaries?: SalaryRecord[];
          };
          if (Array.isArray(parsed.accounts) && parsed.accounts.length > 0) {
            setAccounts(parsed.accounts);
          }
          if (typeof parsed.openingBalance === 'number') setOpeningBalance(parsed.openingBalance);
          if (Array.isArray(parsed.transactions)) setTransactions(parsed.transactions);
          if (Array.isArray(parsed.salaries)) setSalaries(parsed.salaries);
        }
      } catch {
        // ignore storage errors
      }
      setAppError('Network interruption: displaying locally cached snapshot.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAccountingData();
  }, [fetchAccountingData]);

  // Persist non-sensitive accounting backup to localStorage whenever data changes
  useEffect(() => {
    if (dataLoading) return;
    try {
      localStorage.setItem(
        LOCAL_BACKUP_KEY,
        JSON.stringify({ accounts, openingBalance, transactions, salaries }),
      );
    } catch {
      // ignore quota errors
    }
  }, [dataLoading, accounts, openingBalance, transactions, salaries]);

  async function handleDeleteTransaction(id: string) {
    setAppError(null);
    try {
      const res = await fetch(`/api/transactions/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${currentUser.id}`,
          'X-Atlas-Account': currentUser.id,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setAppError(data.error ?? 'Unable to delete transaction.');
        return;
      }
      setTransactions((prev) => prev.filter((t) => t.id !== id));
    } catch {
      setAppError('Network error while deleting transaction.');
    }
  }

  const handleAiStoreSync = useCallback((nextStore: AtlasStoreSnapshot) => {
    if (Array.isArray(nextStore.accounts) && nextStore.accounts.length > 0) {
      setAccounts(nextStore.accounts);
    }
    if (typeof nextStore.openingBalance === 'number') {
      setOpeningBalance(nextStore.openingBalance);
    }
    if (Array.isArray(nextStore.transactions)) {
      setTransactions(nextStore.transactions);
    }
    if (Array.isArray(nextStore.salaries)) {
      setSalaries(nextStore.salaries);
    }
  }, []);

  const accountSummaries = useMemo(
    () => computeAccountLedgerSummaries(accounts, transactions),
    [accounts, transactions],
  );

  const cashSummary = useMemo(
    () => computeCompanyCashSummary(openingBalance, accounts, transactions, salaries),
    [openingBalance, accounts, transactions, salaries],
  );

  const referenceDate = useMemo(() => {
    const fallbackDate = new Date().toISOString().slice(0, 10);
    if (transactions.length === 0) return fallbackDate;
    const latest = transactions.reduce(
      (max, tx) => (tx.date > max ? tx.date : max),
      transactions[0].date,
    );
    return latest || fallbackDate;
  }, [transactions]);

  const monthMetrics = useMemo(
    () => computePeriodMetrics(transactions, 'month', referenceDate),
    [transactions, referenceDate],
  );

  const quarterMetrics = useMemo(
    () => computePeriodMetrics(transactions, 'quarter', referenceDate),
    [transactions, referenceDate],
  );

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Dark Slate Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-slate-900 text-slate-100 flex-col justify-between border-r border-slate-800">
        <div className="p-5 space-y-6">
          <div className="flex items-center gap-3 px-1">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 flex items-center justify-center text-white shrink-0">
              <Compass className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <span className="font-display text-base font-bold text-white block leading-tight">
                Atlas Trails
              </span>
              <span className="text-[11px] text-slate-400 block">
                Accounting &amp; Cash Control
              </span>
            </div>
          </div>

          <nav aria-label="Main navigation" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors text-left cursor-pointer ${
                    isActive
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="sidebar-account-switch"
              className="block text-[11px] font-medium text-slate-400"
            >
              Active Account
            </label>
            <select
              id="sidebar-account-switch"
              value={currentUser.id}
              onChange={(e) => setActiveAccountId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.role === 'admin' ? 'Admin' : 'Account Holder'})
                </option>
              ))}
            </select>
            <span className="text-[11px] text-slate-400 block truncate">
              {currentUser.designation}
            </span>
          </div>

          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAddAccountModalOpen(true)}
              className="w-full h-8 px-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Company Account</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="w-full h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Company Settings</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="lg:hidden w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shrink-0">
                <Compass className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
                  {activeNav.label}
                </h1>
                <p className="text-[11px] text-slate-500 truncate">
                  Atlas Trails · Active: {currentUser.name} ({accounts.length} Company Accounts)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Switch active account"
                value={currentUser.id}
                onChange={(e) => setActiveAccountId(e.target.value)}
                className="lg:hidden h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.role === 'admin' ? 'Admin' : 'View'})
                  </option>
                ))}
              </select>

              {currentUser.role === 'admin' ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setEntryModalState({
                        open: true,
                        accountId: currentUser.id,
                        type: 'given',
                        isAdjustmentMode: false,
                      })
                    }
                    className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Record Entry</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('ai')}
                    className="hidden sm:inline-flex h-9 px-3 rounded-lg border border-emerald-600/40 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 whitespace-nowrap items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Smart AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('excel')}
                    className="hidden sm:inline-flex h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upload Excel</span>
                  </button>
                </>
              ) : (
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap px-2">
                  View-Only · Admin:{' '}
                  {accounts
                    .filter((a) => a.role === 'admin')
                    .map((a) => a.name)
                    .join(' & ')}
                </span>
              )}

              <button
                type="button"
                onClick={() => exportAllDataToExcel(transactions, accountSummaries, salaries)}
                className="hidden md:inline-flex h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export Backup</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                aria-label="Company settings"
                className="lg:hidden h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer"
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Mobile Tab Strip */}
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden mt-3 flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                    isActive
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-5">
          {appError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center justify-between gap-3"
            >
              <span>{appError}</span>
              <button
                type="button"
                onClick={() => setAppError(null)}
                className="text-red-800 underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {dataLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Loading Atlas Trails accounting records...
            </div>
          ) : (
            <>
              {activeTab === 'executive' && (
                <ExecutiveSummaryView
                  cashSummary={cashSummary}
                  monthMetrics={monthMetrics}
                  quarterMetrics={quarterMetrics}
                  accountSummaries={accountSummaries}
                  onNavigateLedgers={(accId) => {
                    setSelectedAccountId(accId ?? 'ALL');
                    setActiveTab('ledgers');
                  }}
                  onNavigatePaymentModes={() => setActiveTab('modes')}
                />
              )}

              {activeTab === 'ledgers' && (
                <AccountLedgersView
                  accountSummaries={accountSummaries}
                  transactions={transactions}
                  currentUser={currentUser}
                  selectedAccountId={selectedAccountId}
                  onSelectAccount={setSelectedAccountId}
                  onQuickAdjust={(accountId) =>
                    setEntryModalState({
                      open: true,
                      accountId,
                      type: 'taken',
                      isAdjustmentMode: true,
                    })
                  }
                  onOpenNewEntry={(accountId) =>
                    setEntryModalState({
                      open: true,
                      accountId: accountId ?? currentUser.id,
                      type: 'given',
                      isAdjustmentMode: false,
                    })
                  }
                  onOpenAddAccount={() => setAddAccountModalOpen(true)}
                  onDeleteTransaction={handleDeleteTransaction}
                />
              )}

              {activeTab === 'modes' && (
                <PaymentModesView
                  transactions={transactions}
                  currentUser={currentUser}
                  onOpenNewExpense={() =>
                    setEntryModalState({
                      open: true,
                      accountId: currentUser.id,
                      type: 'given',
                      isAdjustmentMode: false,
                    })
                  }
                />
              )}

              {activeTab === 'salary' && (
                <SalaryManagementView
                  salaries={salaries}
                  currentUser={currentUser}
                  token={currentUser.id}
                  onSalaryAdded={(sal) => setSalaries((prev) => [...prev, sal])}
                  onSalaryRevised={(updated) =>
                    setSalaries((prev) =>
                      prev.map((item) => (item.id === updated.id ? updated : item)),
                    )
                  }
                />
              )}

              {activeTab === 'excel' && (
                <ExcelSyncView
                  accounts={accounts}
                  currentUser={currentUser}
                  transactions={transactions}
                  accountSummaries={accountSummaries}
                  salaries={salaries}
                  token={currentUser.id}
                  onImported={(imported) => setTransactions((prev) => [...imported, ...prev])}
                  onStoreUpdated={handleAiStoreSync}
                />
              )}

              {activeTab === 'ai' && (
                <SmartAiView
                  currentUser={currentUser}
                  token={currentUser.id}
                  onStoreUpdated={handleAiStoreSync}
                  onNavigateExcel={() => setActiveTab('excel')}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Record Entry / Quick +/- Adjustment Modal */}
      {entryModalState.open && (
        <EntryModal
          accounts={accounts}
          currentUser={currentUser}
          token={currentUser.id}
          initialAccountId={entryModalState.accountId}
          initialType={entryModalState.type}
          isAdjustmentMode={entryModalState.isAdjustmentMode}
          onClose={() => setEntryModalState({ open: false })}
          onCreated={(tx) => setTransactions((prev) => [tx, ...prev])}
        />
      )}

      {/* Company Settings Modal */}
      {settingsModalOpen && (
        <SecurityModal
          accounts={accounts}
          currentUser={currentUser}
          openingBalance={openingBalance}
          token={currentUser.id}
          onClose={() => setSettingsModalOpen(false)}
          onOpeningBalanceUpdated={(nextBalance) => setOpeningBalance(nextBalance)}
          onResetDemo={(payload) => {
            setOpeningBalance(payload.openingBalance);
            setTransactions(payload.transactions);
            setSalaries(payload.salaries);
          }}
        />
      )}

      {/* Add Company Account Modal (Admin Only) */}
      {addAccountModalOpen && currentUser.role === 'admin' && (
        <AddAccountModal
          token={currentUser.id}
          onClose={() => setAddAccountModalOpen(false)}
          onAccountCreated={(newAccount, newSalary) => {
            setAccounts((prev) => [...prev, newAccount]);
            setSalaries((prev) => [...prev, newSalary]);
          }}
        />
      )}
    </div>
  );
}
