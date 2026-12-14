import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from 'lucide-react';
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
  onOpenSettle: (params: {
    accountId: string;
    type: LedgerEntryType;
    amount: string;
    payee: string;
    description: string;
    isAdjustmentMode: boolean;
  }) => void;
  onOpenNewEntry: (accountId?: string) => void;
  onOpenAddAccount?: () => void;
  onDeleteTransaction: (id: string) => Promise<void>;
}

const TYPE_DISPLAY: Record<
  LedgerEntryType,
  { label: string; badgeClass: string }
> = {
  taken: {
    label: 'Company Advance',
    badgeClass: 'bg-[#FEF5E7] text-[#B4690E] border-[#F3DCB8]',
  },
  given: {
    label: 'Own Pocket / Return',
    badgeClass: 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]',
  },
  expense: {
    label: 'Direct Expense',
    badgeClass: 'bg-[#FBEAEA] text-[#9E2A2B] border-[#F0C8C8]',
  },
  revenue: {
    label: 'Company Revenue',
    badgeClass: 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]',
  },
};

const AVATAR_TONES = [
  'bg-[#C45D28] text-[#FFFDF9]',
  'bg-[#8E352E] text-[#FFFDF9]',
  'bg-[#D98A4E] text-[#FFFDF9]',
  'bg-[#4A6B5D] text-[#FFFDF9]',
];

export function AccountLedgersView({
  accountSummaries,
  transactions,
  currentUser,
  selectedAccountId,
  onSelectAccount,
  onQuickAdjust,
  onOpenSettle,
  onOpenNewEntry,
  onOpenAddAccount,
  onDeleteTransaction,
}: AccountLedgersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (selectedAccountId !== 'ALL' && tx.accountId !== selectedAccountId) return false;
        if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
        if (modeFilter !== 'ALL' && tx.paymentMode !== modeFilter) return false;
        if (q) {
          const hay =
            `${tx.accountName} ${tx.payee} ${tx.category} ${tx.description} ${tx.paymentMode} ${tx.voucherNumber ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt),
      );
  }, [transactions, selectedAccountId, typeFilter, modeFilter, searchQuery]);

  const activeAccountLabel =
    selectedAccountId === 'ALL'
      ? 'All Company Accounts'
      : accountSummaries.find((s) => s.account.id === selectedAccountId)?.account.name ??
        'Selected Account';

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteTransaction(id);
    } finally {
      setDeletingId(null);
    }
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function triggerSettle(summary: AccountLedgerSummary) {
    const isMemberOwesCo = summary.status === 'owes_company';
    onOpenSettle({
      accountId: summary.account.id,
      type: isMemberOwesCo ? 'given' : 'taken',
      amount: String(summary.netAmount),
      payee: isMemberOwesCo
        ? 'Atlas Trails Company Account'
        : `${summary.account.name} Settlement`,
      description: isMemberOwesCo
        ? `Settlement received from ${summary.account.name}`
        : `Reimbursement paid to ${summary.account.name}`,
      isAdjustmentMode: true,
    });
  }

  const isAdmin = currentUser.role === 'admin';

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl p-4 text-xs text-[#6E5649] shadow-atlas">
          View-only ledger access: Only Admins can record entries, make +/- adjustments, settle balances, add accounts, or delete transactions.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#8E352E]">
            Company Account Ledgers ({accountSummaries.length})
          </h2>
          <p className="text-xs text-[#6E5649] mt-0.5">
            Select any member card to filter their Lena-Dena statement, or use quick Settle &amp; +/- adjustments.
          </p>
        </div>

        {isAdmin && onOpenAddAccount && (
          <button
            type="button"
            onClick={onOpenAddAccount}
            className="h-9 px-3.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#C45D28]" aria-hidden="true" />
            <span>Add Account</span>
          </button>
        )}
      </div>

      {/* Dedicated Receivables & Payables Account Cards */}
      <section
        aria-label="Account Holder Receivables and Payables Cards"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {accountSummaries.map((summary, idx) => {
          const isSelected = selectedAccountId === summary.account.id;
          const totalFlow =
            summary.moneyTakenFromCompany + summary.moneyGivenOrSpentForCompany;
          const takenPct =
            totalFlow > 0
              ? Math.round((summary.moneyTakenFromCompany / totalFlow) * 100)
              : 0;
          const spentPct = totalFlow > 0 ? 100 - takenPct : 0;

          const statusPillClass =
            summary.status === 'owes_company'
              ? 'bg-[#FBEAEA] text-[#9E2A2B] border-[#F0C8C8]'
              : summary.status === 'receivable_from_company'
                ? 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]'
                : 'bg-[#F5ECE0] text-[#6E5649] border-[#E4D5C3]';

          const statusHint =
            summary.status === 'owes_company'
              ? 'Company ko dene hain'
              : summary.status === 'receivable_from_company'
                ? 'Company se lene hain'
                : 'Balanced';

          const initials = summary.account.name
            .split(' ')
            .map((part) => part[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();

          return (
            <div
              key={summary.account.id}
              className={`bg-[#FFFDF9] rounded-2xl border p-5 shadow-atlas flex flex-col justify-between gap-4 transition-all ${
                isSelected
                  ? 'border-[#C45D28] ring-2 ring-[#C45D28]/25'
                  : 'border-[#E4D5C3] hover:border-[#C45D28]/60'
              }`}
            >
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectAccount(isSelected ? 'ALL' : summary.account.id)}
                    className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0"
                  >
                    <span
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        AVATAR_TONES[idx % AVATAR_TONES.length]
                      }`}
                    >
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-serif text-base font-semibold text-[#2C1A15] group-hover:text-[#C45D28] truncate">
                        {summary.account.name}
                      </h3>
                      <p className="text-[11px] text-[#6E5649] truncate">
                        {summary.account.role === 'admin' ? 'Admin' : 'Member'} · {summary.transactionCount}{' '}
                        {summary.transactionCount === 1 ? 'entry' : 'entries'}
                      </p>
                    </div>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onQuickAdjust(summary.account.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E4D5C3] bg-[#F5ECE0]/70 hover:bg-[#F5ECE0] text-[11px] font-semibold text-[#2C1A15] whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[#8E352E]" aria-hidden="true" />
                      <span>+/- Adj</span>
                    </button>
                  )}
                </div>

                {/* Taken vs. Spent Progress */}
                <div className="space-y-2 pt-2 border-t border-[#E4D5C3]/70 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#6E5649]">Taken from Company</span>
                    <span className="font-mono tabular-nums font-semibold text-[#2C1A15]">
                      {formatINR(summary.moneyTakenFromCompany)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#6E5649]">Given / Spent for Co.</span>
                    <span className="font-mono tabular-nums font-semibold text-[#2C1A15]">
                      {formatINR(summary.moneyGivenOrSpentForCompany)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#F5ECE0] overflow-hidden flex">
                    {totalFlow > 0 && (
                      <>
                        <div
                          className="h-full bg-[#C45D28]"
                          style={{ width: `${takenPct}%` }}
                          title={`Taken: ${takenPct}%`}
                        />
                        <div
                          className="h-full bg-[#4A6B5D]"
                          style={{ width: `${spentPct}%` }}
                          title={`Spent / Returned: ${spentPct}%`}
                        />
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E4D5C3]/70 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectAccount(isSelected ? 'ALL' : summary.account.id)}
                  className={`px-2.5 py-1.5 rounded-xl border text-left cursor-pointer transition-opacity hover:opacity-90 ${statusPillClass}`}
                >
                  <span className="font-mono tabular-nums text-sm font-bold block leading-tight">
                    {formatINR(summary.netAmount)}
                  </span>
                  <span className="text-[10px] font-semibold block leading-tight mt-0.5">
                    {statusHint}
                  </span>
                </button>

                {isAdmin && summary.netAmount > 0 ? (
                  <button
                    type="button"
                    onClick={() => triggerSettle(summary)}
                    className="h-8 px-3 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-[#FFFDF9] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Settle</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectAccount(isSelected ? 'ALL' : summary.account.id)}
                    className="text-xs font-semibold text-[#8E352E] hover:text-[#C45D28] cursor-pointer"
                  >
                    {isSelected ? 'Showing' : 'Filter'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Detailed Account Statement Table with Progressive Disclosure */}
      <section
        aria-label="Detailed account statement"
        className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden"
      >
        <div className="p-5 border-b border-[#E4D5C3] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
              Account Statement · {activeAccountLabel}
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Showing {filteredTransactions.length} of {transactions.length} records. Click any row to view full remarks, voucher number, and double-entry Dr/Cr lines.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial min-w-[200px]">
              <Search
                className="w-3.5 h-3.5 text-[#6E5649] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search payee, voucher, notes..."
                className="w-full h-9 pl-8 pr-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] placeholder-[#6E5649]/60 focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
              />
            </div>

            <select
              aria-label="Filter by account holder"
              value={selectedAccountId}
              onChange={(e) => onSelectAccount(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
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
              className="h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
            >
              <option value="ALL">All Types</option>
              <option value="taken">Company Advance (Taken)</option>
              <option value="given">Own Pocket / Return (Given)</option>
              <option value="expense">Direct Expense</option>
              <option value="revenue">Company Revenue</option>
            </select>

            <select
              aria-label="Filter by payment mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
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
                className="h-9 px-3.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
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
              <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Payee / Note</th>
                <th className="py-3 px-4">Person</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center text-[#6E5649]">
                    No ledger entries match the current filters.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const typeMeta = TYPE_DISPLAY[tx.type];
                  const isExpanded = Boolean(expandedIds[tx.id]);
                  const amountColor =
                    tx.type === 'revenue' || tx.type === 'given'
                      ? 'text-[#2E6F40]'
                      : 'text-[#9E2A2B]';

                  return (
                    <React.Fragment key={tx.id}>
                      <tr
                        onClick={() => toggleExpand(tx.id)}
                        className="hover:bg-[#F5ECE0]/45 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                          {tx.date}
                        </td>
                        <td className="py-3 px-4 max-w-md">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#2C1A15]">
                              {tx.payee}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${typeMeta.badgeClass}`}
                            >
                              {typeMeta.label}
                              {tx.isAdjustment ? ' · Adj' : ''}
                            </span>
                          </div>
                          {!isExpanded && tx.description && (
                            <p className="text-[11px] text-[#6E5649] truncate max-w-md mt-0.5">
                              {tx.category} · {tx.description}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#2C1A15] whitespace-nowrap">
                          {tx.accountName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-[#F5ECE0] border border-[#E4D5C3] text-[11px] font-medium text-[#2C1A15]">
                            {tx.paymentMode}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${amountColor}`}
                        >
                          {formatINR(tx.amount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpand(tx.id);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? 'Collapse entry details' : 'Expand entry details'}
                            className="p-1.5 rounded-lg text-[#6E5649] hover:text-[#2C1A15] hover:bg-[#F5ECE0] cursor-pointer inline-flex items-center"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#F5ECE0]/45">
                          <td colSpan={6} className="px-4 py-4">
                            <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-xl p-4 space-y-3">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs flex-1">
                                  <div>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block">
                                      Category
                                    </span>
                                    <span className="font-semibold text-[#2C1A15]">
                                      {tx.category}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block">
                                      Voucher #
                                    </span>
                                    <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                                      {tx.voucherNumber || 'Auto-Voucher'}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block">
                                      GST / Invoice
                                    </span>
                                    <span className="text-[#2C1A15]">
                                      {tx.gstAmount
                                        ? `${formatINR(tx.gstAmount)} (${tx.gstRate ?? 0}%)${tx.invoiceNumber ? ` · ${tx.invoiceNumber}` : ''}`
                                        : tx.invoiceNumber || 'Not applicable'}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block">
                                      Reconciliation
                                    </span>
                                    <span className="text-[#2C1A15]">
                                      {tx.reconciled
                                        ? `Cleared${tx.reconciledDate ? ` (${tx.reconciledDate})` : ''}`
                                        : 'Pending / Cash'}
                                    </span>
                                  </div>
                                </div>

                                {isAdmin && (
                                  <button
                                    type="button"
                                    disabled={deletingId === tx.id}
                                    onClick={() => handleDelete(tx.id)}
                                    aria-label={`Delete entry for ${tx.payee}`}
                                    className="px-3 py-1.5 rounded-lg border border-[#F0C8C8] bg-[#FBEAEA] hover:bg-[#9E2A2B] text-[#9E2A2B] hover:text-[#FFFDF9] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>
                                      {deletingId === tx.id ? 'Deleting...' : 'Delete Entry'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block">
                                  Full Remarks &amp; Notes
                                </span>
                                <p className="text-xs text-[#2C1A15] mt-0.5">
                                  {tx.description || 'No additional remarks recorded.'}
                                </p>
                              </div>

                              {tx.lines && tx.lines.length > 0 && (
                                <div className="pt-2 border-t border-[#E4D5C3]/70">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5649] block mb-1.5">
                                    Double-Entry Journal Posting
                                  </span>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {tx.lines.map((line, lineIdx) => (
                                      <div
                                        key={`${tx.id}-jl-${lineIdx}`}
                                        className="px-2.5 py-1.5 rounded-lg bg-[#F5ECE0]/70 border border-[#E4D5C3]/70 flex items-center justify-between gap-2 text-[11px]"
                                      >
                                        <span className="font-medium text-[#2C1A15] truncate">
                                          {line.coaName}
                                        </span>
                                        <span className="font-mono tabular-nums font-semibold text-[#8E352E] shrink-0">
                                          {line.debit > 0
                                            ? `Dr ${formatINR(line.debit)}`
                                            : `Cr ${formatINR(line.credit)}`}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
