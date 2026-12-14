import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CreditCard,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Plus,
  ReceiptIndianRupee,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  WalletCards,
} from 'lucide-react';
import { AccountLedgersView } from './components/AccountLedgersView.tsx';
import { AddAccountModal } from './components/AddAccountModal.tsx';
import { AtlasLogo } from './components/AtlasLogo.tsx';
import { AuditBrsLocksView } from './components/AuditBrsLocksView.tsx';
import { EntryModal } from './components/EntryModal.tsx';
import { ExcelSyncView } from './components/ExcelSyncView.tsx';
import { ExecutiveSummaryView } from './components/ExecutiveSummaryView.tsx';
import { FinancialReportsView } from './components/FinancialReportsView.tsx';
import { useFirebaseWorkspace } from './components/FirebaseProvider.tsx';
import { GstBillsView } from './components/GstBillsView.tsx';
import { LoginWall } from './components/LoginWall.tsx';
import { PaymentModesView } from './components/PaymentModesView.tsx';
import { SalaryManagementView } from './components/SalaryManagementView.tsx';
import { SecurityModal } from './components/SecurityModal.tsx';
import { SmartAiView } from './components/SmartAiView.tsx';
import { exportAllDataToExcel } from './lib/excel.ts';
import {
  computeAccountLedgerSummaries,
  computeCompanyCashSummary,
  computePeriodMetrics,
} from './lib/finance.ts';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  deleteTransactionInDb,
} from './lib/firestoreStore.ts';
import type { AccountHolder, FinancialYearId, LedgerEntryType } from './lib/types.ts';

type ActiveTab =
  | 'executive'
  | 'ledgers'
  | 'modes'
  | 'reports'
  | 'gst'
  | 'salary'
  | 'excel'
  | 'audit'
  | 'ai';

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
  { id: 'reports', label: 'Financial Statements', shortLabel: 'Reports', icon: BarChart3 },
  { id: 'gst', label: 'Bills, Invoices & GST', shortLabel: 'GST/Bills', icon: ReceiptIndianRupee },
  { id: 'salary', label: 'Salary & Payroll', shortLabel: 'Payroll', icon: WalletCards },
  { id: 'excel', label: 'Excel Upload & Backup', shortLabel: 'Excel', icon: FileSpreadsheet },
  { id: 'audit', label: 'BRS, Locks & Audit Log', shortLabel: 'BRS/Audit', icon: ShieldCheck },
  { id: 'ai', label: 'Smart AI Copilot', shortLabel: 'Smart AI', icon: Sparkles },
];

export default function App() {
  const {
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
    activeAccountId,
    setActiveAccountId,
    signInWithGoogle,
    signInAsGuest,
    signOutUser,
    wipeAllDatabaseData,
    restoreDefaultWorkspace,
  } = useFirebaseWorkspace();

  const [appError, setAppError] = useState<string | null>(null);
  const [restoringWorkspace, setRestoringWorkspace] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('executive');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [selectedFy, setSelectedFy] = useState<FinancialYearId>('FY2026-27');
  const [entryModalState, setEntryModalState] = useState<{
    open: boolean;
    accountId?: string;
    type?: LedgerEntryType;
    amount?: string;
    payee?: string;
    description?: string;
    isAdjustmentMode?: boolean;
  }>({ open: false });
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [addAccountModalOpen, setAddAccountModalOpen] = useState(false);

  const isGuest = Boolean(access?.isGuest || firebaseUser?.isAnonymous);
  const isWorkspaceAdmin = !isGuest && access?.workspaceRole === 'admin';

  const currentUser = useMemo<AccountHolder>(() => {
    if (isGuest) {
      return {
        id: 'guest',
        name: 'Guest Viewer',
        username: 'guest',
        email: '',
        role: 'member',
        designation: 'Guest (View-Only)',
      };
    }
    const found = accounts.find((a) => a.id === activeAccountId) ?? accounts[0];
    if (!found) {
      return {
        id: 'admin-owner',
        name: firebaseUser?.displayName || 'Workspace Admin',
        username: 'admin',
        email: firebaseUser?.email || access?.userEmail || '',
        role: isWorkspaceAdmin ? 'admin' : 'member',
        designation: 'Empty Database',
      };
    }
    if (!isWorkspaceAdmin && found.role === 'admin') {
      return { ...found, role: 'member' as const };
    }
    return found;
  }, [accounts, activeAccountId, isGuest, isWorkspaceAdmin, firebaseUser, access]);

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

  async function handleDeleteTransaction(id: string) {
    if (!firebaseUser) return;
    setAppError(null);
    const target = transactions.find((t) => t.id === id);
    if (!target) {
      setAppError('Transaction not found.');
      return;
    }
    try {
      await deleteTransactionInDb({
        ownerUid: firebaseUser.uid,
        actor: currentUser,
        tx: target,
        lockedMonths,
      });
    } catch (err) {
      setAppError(err instanceof Error ? err.message : 'Unable to delete transaction.');
    }
  }

  function openQuickEntryDrawer() {
    setEntryModalState({
      open: true,
      accountId: currentUser.id,
      type: 'given',
      isAdjustmentMode: false,
    });
  }

  if (!authReady || accessLoading) {
    return (
      <div className="min-h-screen bg-[#F5ECE0] text-[#2C1A15] flex items-center justify-center p-6">
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas px-8 py-7 text-center space-y-3">
          <div className="flex justify-center">
            <AtlasLogo size="md" />
          </div>
          <p className="text-xs font-medium text-[#6E5649]">
            Connecting to Atlas Trails Cloud Ledger...
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !access?.authorized) {
    return (
      <LoginWall
        signedInEmail={firebaseUser?.email}
        accessReason={access?.reason}
        authError={authError}
        loading={accessLoading}
        onGoogleSignIn={signInWithGoogle}
        onGuestSignIn={signInAsGuest}
        onSignOut={signOutUser}
      />
    );
  }

  async function handleRestoreWorkspaceClick() {
    setAppError(null);
    setRestoringWorkspace(true);
    try {
      await restoreDefaultWorkspace();
    } catch (err) {
      setAppError(err instanceof Error ? err.message : 'Unable to restore default accounts.');
    } finally {
      setRestoringWorkspace(false);
    }
  }

  const ownerUid = firebaseUser.uid;
  const userEmail = isGuest ? 'Guest (View-Only)' : (firebaseUser.email ?? access.userEmail);
  const isBootstrapAdminUser =
    !isGuest &&
    isWorkspaceAdmin &&
    (firebaseUser.email ?? access.userEmail).trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F5ECE0] text-[#2C1A15] flex flex-col lg:flex-row">
      {/* Desktop Deep Rust Editorial Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-[#8E352E] text-[#FFFDF9] flex-col justify-between border-r border-[#732923] overflow-y-auto">
        <div className="p-5 space-y-6">
          <div className="bg-[#FFFDF9] rounded-2xl px-4 py-3.5 border border-[#E4D5C3] shadow-xs">
            <AtlasLogo size="md" className="block" />
            <span className="text-[11px] font-medium text-[#6E5649] block mt-1">
              Financial &amp; Expense Control
            </span>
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
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors text-left cursor-pointer ${
                    isActive
                      ? 'bg-[#C45D28] text-[#FFFDF9] shadow-xs'
                      : 'text-[#F5ECE0]/85 hover:text-[#FFFDF9] hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/15 space-y-3 bg-[#7A2C26]/70">
          <div className="space-y-1.5">
            <label
              htmlFor="sidebar-account-switch"
              className="block text-[11px] font-medium text-[#F5ECE0]/75"
            >
              Active Ledger Account
            </label>
            <select
              id="sidebar-account-switch"
              value={currentUser.id}
              disabled={!isWorkspaceAdmin || accounts.length === 0}
              onChange={(e) => setActiveAccountId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-xl bg-[#FFFDF9] border border-[#E4D5C3] disabled:opacity-75 text-xs font-semibold text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
            >
              {isGuest || accounts.length === 0 ? (
                <option value={currentUser.id}>
                  {isGuest ? 'Guest (View-Only)' : 'No Accounts Yet'}
                </option>
              ) : (
                accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.role === 'admin' ? 'Admin' : 'Member'})
                  </option>
                ))
              )}
            </select>
            <span className="text-[11px] text-[#F5ECE0]/75 block truncate">
              {userEmail}
            </span>
          </div>

          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAddAccountModalOpen(true)}
              className="w-full h-9 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-semibold text-[#FFFDF9] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Company Account</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="h-8 px-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-[#FFFDF9] flex items-center justify-center gap-1 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Settings</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="h-8 px-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-[#F5ECE0] flex items-center justify-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Ivory Top Header */}
        <header className="no-print sticky top-0 z-30 bg-[#FFFDF9]/95 backdrop-blur-xs border-b border-[#E4D5C3] px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden shrink-0">
                <AtlasLogo size="sm" />
              </div>
              <div className="min-w-0">
                <h1 className="font-serif text-lg sm:text-xl font-semibold text-[#8E352E] truncate">
                  {activeNav.label}
                </h1>
                <p className="text-[11px] text-[#6E5649] truncate">
                  Active: {currentUser.name} · {accounts.length} Accounts
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Switch active account"
                value={currentUser.id}
                disabled={!isWorkspaceAdmin || accounts.length === 0}
                onChange={(e) => setActiveAccountId(e.target.value)}
                className="lg:hidden h-9 px-2 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] disabled:opacity-70 text-xs font-semibold text-[#2C1A15]"
              >
                {isGuest || accounts.length === 0 ? (
                  <option value={currentUser.id}>
                    {isGuest ? 'Guest (View)' : 'Empty DB'}
                  </option>
                ) : (
                  accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.role === 'admin' ? 'Admin' : 'View'})
                    </option>
                  ))
                )}
              </select>

              {currentUser.role === 'admin' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('ai')}
                    className="hidden sm:inline-flex h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/70 hover:bg-[#F5ECE0] text-xs font-semibold text-[#8E352E] whitespace-nowrap items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#C45D28]" aria-hidden="true" />
                    <span>Smart AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('excel')}
                    className="hidden sm:inline-flex h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] whitespace-nowrap items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#8E352E]" aria-hidden="true" />
                    <span>Excel Sync</span>
                  </button>

                  <button
                    type="button"
                    disabled={accounts.length === 0}
                    onClick={openQuickEntryDrawer}
                    className="hidden lg:inline-flex h-9 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-50 text-xs font-semibold text-[#FFFDF9] whitespace-nowrap items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>+ Log Expense / Entry</span>
                  </button>
                </>
              ) : (
                <span className="text-xs font-medium text-[#6E5649] whitespace-nowrap px-2">
                  {isGuest ? 'Guest · View-Only' : 'View-Only Access'}
                </span>
              )}

              <button
                type="button"
                onClick={() =>
                  exportAllDataToExcel(
                    transactions,
                    accountSummaries,
                    salaries,
                    accounts,
                    openingBalance,
                    bills,
                    auditLogs,
                  )
                }
                className="hidden md:inline-flex h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] whitespace-nowrap items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#8E352E]" aria-hidden="true" />
                <span>Export CA Pack</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                aria-label="Company settings"
                className="lg:hidden h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-[#2C1A15] cursor-pointer"
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => void signOutUser()}
                aria-label="Sign out"
                className="lg:hidden h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-[#2C1A15] cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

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
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                    isActive
                      ? 'bg-[#C45D28] text-[#FFFDF9] border-[#C45D28]'
                      : 'bg-[#F5ECE0]/70 text-[#2C1A15] border-[#E4D5C3]'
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
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto space-y-5">
          {appError && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs font-medium text-[#9E2A2B] flex items-center justify-between gap-3"
            >
              <span>{appError}</span>
              <button
                type="button"
                onClick={() => setAppError(null)}
                className="text-[#9E2A2B] underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {dataLoading ? (
            <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-10 text-center text-sm text-[#6E5649]">
              Syncing Atlas Trails ledgers from Cloud Firestore...
            </div>
          ) : (
            <>
              {!workspaceExists && (
                <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <h2 className="font-serif text-base font-semibold text-[#8E352E]">
                      Database Is Currently Empty
                    </h2>
                    <p className="text-xs text-[#6E5649]">
                      All workspace records have been cleared from Cloud Firestore.
                    </p>
                  </div>
                  {isWorkspaceAdmin && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAddAccountModalOpen(true)}
                        className="h-9 px-3.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-[#8E352E]" aria-hidden="true" />
                        <span>Add First Account</span>
                      </button>
                      <button
                        type="button"
                        disabled={restoringWorkspace}
                        onClick={() => void handleRestoreWorkspaceClick()}
                        className="h-9 px-3.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {restoringWorkspace ? 'Restoring...' : 'Restore Default 4 Accounts'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'executive' && (
                <ExecutiveSummaryView
                  cashSummary={cashSummary}
                  monthMetrics={monthMetrics}
                  quarterMetrics={quarterMetrics}
                  accountSummaries={accountSummaries}
                  currentUser={currentUser}
                  onNavigateLedgers={(accId) => {
                    setSelectedAccountId(accId ?? 'ALL');
                    setActiveTab('ledgers');
                  }}
                  onNavigatePaymentModes={() => setActiveTab('modes')}
                  onOpenSettle={(params) =>
                    setEntryModalState({
                      open: true,
                      ...params,
                    })
                  }
                  onQuickLogEntry={openQuickEntryDrawer}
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
                  onOpenSettle={(params) =>
                    setEntryModalState({
                      open: true,
                      ...params,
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
                  onOpenNewExpense={openQuickEntryDrawer}
                />
              )}

              {activeTab === 'reports' && (
                <FinancialReportsView
                  accounts={accounts}
                  openingBalance={openingBalance}
                  transactions={transactions}
                  salaries={salaries}
                  bills={bills}
                  auditLogs={auditLogs}
                  accountSummaries={accountSummaries}
                  selectedFy={selectedFy}
                  onChangeFy={setSelectedFy}
                />
              )}

              {activeTab === 'gst' && (
                <GstBillsView
                  accounts={accounts}
                  transactions={transactions}
                  bills={bills}
                  lockedMonths={lockedMonths}
                  currentUser={currentUser}
                  ownerUid={ownerUid}
                />
              )}

              {activeTab === 'salary' && (
                <SalaryManagementView
                  salaries={salaries}
                  currentUser={currentUser}
                  ownerUid={ownerUid}
                />
              )}

              {activeTab === 'excel' && (
                <ExcelSyncView
                  accounts={accounts}
                  currentUser={currentUser}
                  ownerUid={ownerUid}
                  openingBalance={openingBalance}
                  transactions={transactions}
                  bills={bills}
                  auditLogs={auditLogs}
                  lockedMonths={lockedMonths}
                  accountSummaries={accountSummaries}
                  salaries={salaries}
                />
              )}

              {activeTab === 'audit' && (
                <AuditBrsLocksView
                  accounts={accounts}
                  openingBalance={openingBalance}
                  transactions={transactions}
                  lockedMonths={lockedMonths}
                  auditLogs={auditLogs}
                  currentUser={currentUser}
                  ownerUid={ownerUid}
                />
              )}

              {activeTab === 'ai' && (
                <SmartAiView
                  accounts={accounts}
                  openingBalance={openingBalance}
                  transactions={transactions}
                  salaries={salaries}
                  lockedMonths={lockedMonths}
                  currentUser={currentUser}
                  ownerUid={ownerUid}
                  onNavigateExcel={() => setActiveTab('excel')}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom-Right Floating Action Button (FAB) */}
      {currentUser.role === 'admin' && accounts.length > 0 && (
        <button
          type="button"
          onClick={openQuickEntryDrawer}
          className="no-print lg:hidden fixed bottom-5 right-5 z-40 h-12 px-4 rounded-full bg-[#C45D28] hover:bg-[#A84B1D] text-[#FFFDF9] text-xs font-semibold shadow-atlas-lg inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>+ Log Expense / Entry</span>
        </button>
      )}

      {entryModalState.open && currentUser.role === 'admin' && accounts.length > 0 && (
        <EntryModal
          accounts={accounts}
          currentUser={currentUser}
          ownerUid={ownerUid}
          existingTransactions={transactions}
          lockedMonths={lockedMonths}
          openingBalance={openingBalance}
          salaries={salaries}
          initialAccountId={entryModalState.accountId}
          initialType={entryModalState.type}
          initialAmount={entryModalState.amount}
          initialPayee={entryModalState.payee}
          initialDescription={entryModalState.description}
          isAdjustmentMode={entryModalState.isAdjustmentMode}
          onClose={() => setEntryModalState({ open: false })}
        />
      )}

      {settingsModalOpen && (
        <SecurityModal
          accounts={accounts}
          currentUser={currentUser}
          ownerUid={ownerUid}
          userEmail={userEmail}
          isBootstrapAdmin={isBootstrapAdminUser}
          workspaceExists={workspaceExists}
          openingBalance={openingBalance}
          transactions={transactions}
          bills={bills}
          salaries={salaries}
          onWipeAllDatabaseData={wipeAllDatabaseData}
          onRestoreDefaultWorkspace={restoreDefaultWorkspace}
          onClose={() => setSettingsModalOpen(false)}
        />
      )}

      {addAccountModalOpen && currentUser.role === 'admin' && (
        <AddAccountModal
          ownerUid={ownerUid}
          actor={currentUser}
          existingAccounts={accounts}
          onClose={() => setAddAccountModalOpen(false)}
        />
      )}
    </div>
  );
}
