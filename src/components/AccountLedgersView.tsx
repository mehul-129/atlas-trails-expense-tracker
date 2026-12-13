import React, { useMemo, useState } from 'react';
import { Plus, Search, SlidersHorizontal, Trash2, UserPlus } from 'lucide-react';
import { formatINR } from '../lib/finance.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type AccountLedgerSummary,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
} from '../lib/types.ts';

interface AccountLedgersViewProps {
  accountSummaries: AccountLedgerSummary[];
  transactions: LedgerTransaction[];
  currentUser: AccountHolder;
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  onQuickAdjust: (accountId: string) => void;
  onOpenNewEntry: (accountId?: string) => void;
  onOpenAddAccount?: () => void;
  onDeleteTransaction: (id: string) => Promise<void>;
}

const TYPE_DISPLAY: Record<LedgerEntryType, { label: string; color: string }> = {
  taken: { label: 'Taken from Company', color: 'text-amber-700' },
  given: { label: 'Given / Spent for Co.', color: 'text-emerald-700' },
  expense: { label: 'Direct Expense', color: 'text-red-700' },
  revenue: { label: 'Company Revenue', color: 'text-slate-900' },
};

export function AccountLedgersView({
  accountSummaries,
  transactions,
  currentUser,
  selectedAccountId,
  onSelectAccount,
  onQuickAdjust,
  onOpenNewEntry,
  onOpenAddAccount,
  onDeleteTransaction,
}: AccountLedgersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (selectedAccountId !== 'ALL' && tx.accountId !== selectedAccountId) return false;
        if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
        if (modeFilter !== 'ALL' && tx.paymentMode !== modeFilter) return false;
        if (q) {
          const hay = `${tx.accountName} ${tx.payee} ${tx.category} ${tx.description} ${tx.paymentMode}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt)));
  }, [transactions, selectedAccountId, typeFilter, modeFilter, searchQuery]);

  const activeAccountLabel =
    selectedAccountId === 'ALL'
      ? 'All Company Accounts'
      : accountSummaries.find((s) => s.account.id === selectedAccountId)?.account.name ?? 'Selected Account';

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteTransaction(id);
    } finally {
      setDeletingId(null);
    }
  }

  const isAdmin = currentUser.role === 'admin';

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
          Read-only ledger view: Only Admins can record entries, make +/- adjustments, add accounts, or delete transactions.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Company Accounts ({accountSummaries.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select any account card to filter its detailed ledger statement below.
          </p>
        </div>

        {isAdmin && onOpenAddAccount && (
          <button
            type="button"
            onClick={onOpenAddAccount}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            <span>Add Account</span>
          </button>
        )}
      </div>

      {/* Dedicated Receivables & Payables Account Cards */}
      <section aria-label="Account Holder Receivables and Payables Cards" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {accountSummaries.map((summary) => {
          const isSelected = selectedAccountId === summary.account.id;
          const statusColor =
            summary.status === 'owes_company'
              ? 'text-amber-700'
              : summary.status === 'receivable_from_company'
                ? 'text-emerald-700'
                : 'text-slate-600';

          return (
            <div
              key={summary.account.id}
              className={`bg-white rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                isSelected ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectAccount(isSelected ? 'ALL' : summary.account.id)}
                    className="text-left cursor-pointer group"
                  >
                    <h3 className="font-display text-base font-bold text-slate-900 group-hover:text-emerald-700">
                      {summary.account.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {summary.account.designation} · {summary.transactionCount}{' '}
                      {summary.transactionCount === 1 ? 'entry' : 'entries'}
                    </p>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onQuickAdjust(summary.account.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
                    >
                      <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                      <span>+ / - Adjust</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Taken from Company</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatINR(summary.moneyTakenFromCompany)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Given / Spent for Co.</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatINR(summary.moneyGivenOrSpentForCompany)}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectAccount(isSelected ? 'ALL' : summary.account.id)}
                className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 w-full text-left cursor-pointer"
              >
                <div>
                  <span className={`text-xs font-bold block ${statusColor}`}>
                    {summary.statusLabel}
                  </span>
                  <span className="text-[11px] text-slate-500 block">Net balance status</span>
                </div>
                <span className={`font-mono tabular-nums text-base font-bold ${statusColor}`}>
                  {formatINR(summary.netAmount)}
                </span>
              </button>
            </div>
          );
        })}
      </section>

      {/* Detailed Account Statement Table */}
      <section
        aria-label="Detailed account statement"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Account Statement · {activeAccountLabel}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing {filteredTransactions.length} of {transactions.length} accounting records
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial min-w-[200px]">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search payee, remarks, category..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <select
              aria-label="Filter by account holder"
              value={selectedAccountId}
              onChange={(e) => onSelectAccount(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="ALL">All Accounts ({accountSummaries.length})</option>
              {accountSummaries.map((s) => (
                <option key={s.account.id} value={s.account.id}>
                  {s.account.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by transaction type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="ALL">All Types</option>
              <option value="taken">Taken from Company</option>
              <option value="given">Given / Spent for Co.</option>
              <option value="expense">Direct Expense</option>
              <option value="revenue">Company Revenue</option>
            </select>

            <select
              aria-label="Filter by payment mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="ALL">All Modes</option>
              {PAYMENT_MODES.map((mode: PaymentMode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>

            {isAdmin && (
              <button
                type="button"
                onClick={() =>
                  onOpenNewEntry(selectedAccountId === 'ALL' ? undefined : selectedAccountId)
                }
                className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Entry</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Account Holder</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Payee / Where Spent</th>
                <th className="py-3 px-4">Category &amp; Remarks</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500">
                    No ledger entries match the current filters.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const typeMeta = TYPE_DISPLAY[tx.type];
                  const canDelete = isAdmin;

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {tx.accountName}
                      </td>
                      <td className={`py-3 px-4 font-semibold whitespace-nowrap ${typeMeta.color}`}>
                        {typeMeta.label}
                        {tx.isAdjustment ? ' · Adj' : ''}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{tx.payee}</td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs">
                        <span className="font-medium text-slate-800">{tx.category}</span>
                        <span className="text-slate-400"> · </span>
                        <span>{tx.description}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{tx.paymentMode}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatINR(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canDelete ? (
                          <button
                            type="button"
                            disabled={deletingId === tx.id}
                            onClick={() => handleDelete(tx.id)}
                            aria-label={`Delete entry for ${tx.payee}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
