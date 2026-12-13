import React, { useMemo, useState } from 'react';
import { Banknote, CreditCard, Landmark, Plus, Smartphone } from 'lucide-react';
import { computePaymentModeSpend, formatINR } from '../lib/finance.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type LedgerTransaction,
  type PaymentMode,
} from '../lib/types.ts';

interface PaymentModesViewProps {
  transactions: LedgerTransaction[];
  currentUser: AccountHolder;
  onOpenNewExpense: () => void;
}

const MODE_ICONS: Record<PaymentMode, React.ComponentType<{ className?: string }>> = {
  UPI: Smartphone,
  NetBanking: Landmark,
  Cash: Banknote,
  'Card / Other': CreditCard,
};

export function PaymentModesView({
  transactions,
  currentUser,
  onOpenNewExpense,
}: PaymentModesViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const [selectedMode, setSelectedMode] = useState<'ALL' | PaymentMode>('ALL');

  const expenseTransactions = useMemo(
    () =>
      transactions
        .filter((tx) => tx.type === 'given' || tx.type === 'expense')
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt))),
    [transactions],
  );

  const modeTotals = useMemo(
    () => computePaymentModeSpend(transactions),
    [transactions],
  );

  const totalAllModes = useMemo(
    () => PAYMENT_MODES.reduce((sum, m) => sum + (modeTotals[m] ?? 0), 0),
    [modeTotals],
  );

  const modeCounts = useMemo(() => {
    const counts: Record<PaymentMode, number> = {
      UPI: 0,
      NetBanking: 0,
      Cash: 0,
      'Card / Other': 0,
    };
    for (const tx of expenseTransactions) {
      counts[tx.paymentMode] = (counts[tx.paymentMode] ?? 0) + 1;
    }
    return counts;
  }, [expenseTransactions]);

  const filteredExpenses = useMemo(() => {
    if (selectedMode === 'ALL') return expenseTransactions;
    return expenseTransactions.filter((tx) => tx.paymentMode === selectedMode);
  }, [expenseTransactions, selectedMode]);

  const selectedTotal =
    selectedMode === 'ALL' ? totalAllModes : modeTotals[selectedMode] ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Expense &amp; Payment Modes
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Click UPI, NetBanking, Cash, or Card / Other below to inspect every vendor and payee breakdown.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={onOpenNewExpense}
            className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log Mode Expense</span>
          </button>
        )}
      </div>

      {/* Mode-Wise Summary Cards */}
      <section
        aria-label="Payment mode totals"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5"
      >
        <button
          type="button"
          onClick={() => setSelectedMode('ALL')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
            selectedMode === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
          }`}
        >
          <span
            className={`text-xs font-semibold block ${
              selectedMode === 'ALL' ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            All Payment Modes
          </span>
          <span className="font-mono tabular-nums text-xl font-bold block">
            {formatINR(totalAllModes)}
          </span>
          <span
            className={`text-[11px] block ${
              selectedMode === 'ALL' ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            {expenseTransactions.length} expense {expenseTransactions.length === 1 ? 'payment' : 'payments'}
          </span>
        </button>

        {PAYMENT_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode];
          const amount = modeTotals[mode] ?? 0;
          const count = modeCounts[mode] ?? 0;
          const pct = totalAllModes > 0 ? Math.round((amount / totalAllModes) * 100) : 0;
          const isActive = selectedMode === mode;

          return (
            <button
              key={mode}
              type="button"
              onClick={() => setSelectedMode(mode)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    isActive ? 'text-slate-200' : 'text-slate-600'
                  }`}
                >
                  {mode}
                </span>
                <Icon
                  className={`w-4 h-4 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
              </div>
              <span className="font-mono tabular-nums text-xl font-bold block">
                {formatINR(amount)}
              </span>
              <span
                className={`text-[11px] block ${
                  isActive ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {count} {count === 1 ? 'payment' : 'payments'} · {pct}% share
              </span>
            </button>
          );
        })}
      </section>

      {/* Drill-Down Vendor / Payee Breakdown Table */}
      <section
        aria-label="Payment mode drill-down details"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {selectedMode === 'ALL'
                ? 'All Expenses · Where & To Whom Paid'
                : `${selectedMode} Payment Drill-Down`}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {filteredExpenses.length} {filteredExpenses.length === 1 ? 'transaction' : 'transactions'} totaling{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatINR(selectedTotal)}
              </span>
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Vendor / Payee (Where Spent)</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Notes / Remarks</th>
                <th className="py-3 px-4">Logged By</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    No expenses recorded under {selectedMode}.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {tx.date}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{tx.payee}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{tx.category}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs">{tx.description}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {tx.accountName}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{tx.paymentMode}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-red-700 whitespace-nowrap">
                      {formatINR(tx.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
