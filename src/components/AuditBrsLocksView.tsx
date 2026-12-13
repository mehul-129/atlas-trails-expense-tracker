import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Lock, Unlock } from 'lucide-react';
import { computeCashAndBankBook } from '../lib/accountingEngine.ts';
import { formatINR } from '../lib/finance.ts';
import type {
  AccountHolder,
  AuditLogEntry,
  LedgerTransaction,
} from '../lib/types.ts';

interface AuditBrsLocksViewProps {
  accounts: AccountHolder[];
  openingBalance: number;
  transactions: LedgerTransaction[];
  lockedMonths: string[];
  auditLogs: AuditLogEntry[];
  currentUser: AccountHolder;
  token: string;
  onReconciledUpdated: (tx: LedgerTransaction, auditLogs?: AuditLogEntry[]) => void;
  onLockedMonthsUpdated: (lockedMonths: string[], auditLogs?: AuditLogEntry[]) => void;
}

export function AuditBrsLocksView({
  accounts,
  openingBalance,
  transactions,
  lockedMonths,
  auditLogs,
  currentUser,
  token,
  onReconciledUpdated,
  onLockedMonthsUpdated,
}: AuditBrsLocksViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const [monthInput, setMonthInput] = useState(defaultMonth);
  const [auditSearch, setAuditSearch] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [lockingMonth, setLockingMonth] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bankBook = useMemo(
    () => computeCashAndBankBook('bank', accounts, openingBalance, transactions),
    [accounts, openingBalance, transactions],
  );

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      `${l.actorName} ${l.action} ${l.details} ${l.reference ?? ''}`.toLowerCase().includes(q),
    );
  }, [auditLogs, auditSearch]);

  async function handleToggleReconcile(txId: string, nextCleared: boolean) {
    setError(null);
    setTogglingId(txId);
    try {
      const res = await fetch(`/api/transactions/${txId}/reconcile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ reconciled: nextCleared }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to update BRS clearance.');
        return;
      }
      onReconciledUpdated(data.transaction, data.auditLogs);
    } catch {
      setError('Network error while updating BRS clearance.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handlePeriodLock(month: string, locked: boolean) {
    setError(null);
    setLockingMonth(true);
    try {
      const res = await fetch('/api/accounting/period-lock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ month, locked }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to update month lock.');
        return;
      }
      onLockedMonthsUpdated(data.lockedMonths, data.auditLogs);
    } catch {
      setError('Network error while updating period lock.');
    } finally {
      setLockingMonth(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Bank Reconciliation (BRS) Summary + Table */}
      <section aria-label="Bank Reconciliation Statement" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Bank Reconciliation (BRS) — Bank, UPI &amp; NetBanking
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare Atlas Trails Book Balance against Cleared Bank Statement Balance
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-[11px] text-slate-500 block">Bank Book Balance</span>
              <span className="font-mono tabular-nums text-base font-bold text-slate-900">
                {formatINR(bankBook.closingBookBalance)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Cleared Bank Balance</span>
              <span className="font-mono tabular-nums text-base font-bold text-emerald-700">
                {formatINR(bankBook.clearedBalance)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Uncleared Difference</span>
              <span
                className={`font-mono tabular-nums text-base font-bold ${
                  Math.abs(bankBook.unclearedDelta) < 0.01 ? 'text-slate-600' : 'text-amber-700'
                }`}
              >
                {formatINR(bankBook.unclearedDelta)}
              </span>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Voucher #</th>
                <th className="py-3 px-4">Party &amp; Narration</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Bank Dr / Cr</th>
                <th className="py-3 px-4 text-right">Statement Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {bankBook.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                    No Bank, UPI, NetBanking, or Card vouchers posted yet.
                  </td>
                </tr>
              ) : (
                bankBook.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {r.date}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {r.voucherNumber}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-slate-900 block">{r.counterAccount}</span>
                      <span className="text-slate-500">{r.particulars}</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{r.mode}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      {r.debit > 0 ? (
                        <span className="text-emerald-700">+{formatINR(r.debit)} Dr</span>
                      ) : (
                        <span className="text-red-700">-{formatINR(r.credit)} Cr</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {isAdmin ? (
                        <button
                          type="button"
                          disabled={togglingId === r.id}
                          onClick={() => handleToggleReconcile(r.id, !r.reconciled)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                            r.reconciled
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                          }`}
                        >
                          {r.reconciled ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Cleared in Bank</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Uncleared</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <span className={`font-semibold ${r.reconciled ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {r.reconciled ? 'Cleared' : 'Uncleared'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Month-End Period Lock Manager */}
      <section aria-label="Month-End Period Lock" className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Month-End Accounting Period Lock
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Once a month is closed and locked, vouchers in that period cannot be created, edited, or deleted. Adjustments require a Journal Voucher in an open month.
            </p>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2">
              <input
                aria-label="Select month to lock"
                type="month"
                value={monthInput}
                onChange={(e) => setMonthInput(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
              />
              <button
                type="button"
                disabled={lockingMonth || !monthInput}
                onClick={() => handlePeriodLock(monthInput, !lockedMonths.includes(monthInput))}
                className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {lockedMonths.includes(monthInput) ? `Unlock ${monthInput}` : `Lock ${monthInput}`}
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lockedMonths.length === 0 ? (
            <span className="text-xs text-slate-500">All accounting months are currently open.</span>
          ) : (
            lockedMonths.map((m) => (
              <div
                key={m}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-800"
              >
                <Lock className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                <span>{m}</span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handlePeriodLock(m, false)}
                    aria-label={`Unlock ${m}`}
                    className="text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Immutable Read-Only Audit Trail */}
      <section aria-label="Accounting Audit Trail" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Immutable Audit Log ({auditLogs.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological read-only trail of every voucher, bill payment, salary change, BRS update, and AI execution.
            </p>
          </div>

          <input
            type="search"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter by actor, voucher, or action..."
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 w-full sm:w-64"
          />
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sticky top-0">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Logged By</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                    No audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {log.timestamp.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {log.actorName}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {log.reference ?? '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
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
