import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Lock, Unlock } from 'lucide-react';
import { computeCashAndBankBook } from '../lib/accountingEngine.ts';
import { formatINR } from '../lib/finance.ts';
import { toggleMonthLockInDb, toggleTransactionReconciledInDb } from '../lib/firestoreStore.ts';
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
  ownerUid: string;
}

export function AuditBrsLocksView({
  accounts,
  openingBalance,
  transactions,
  lockedMonths,
  auditLogs,
  currentUser,
  ownerUid,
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
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) {
      setError('Voucher not found.');
      return;
    }
    setTogglingId(txId);
    try {
      await toggleTransactionReconciledInDb({
        ownerUid,
        actor: currentUser,
        tx,
        reconciled: nextCleared,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update BRS clearance.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handlePeriodLock(month: string, locked: boolean) {
    setError(null);
    setLockingMonth(true);
    try {
      await toggleMonthLockInDb({
        ownerUid,
        actor: currentUser,
        currentLockedMonths: lockedMonths,
        month,
        locked,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update month lock.');
    } finally {
      setLockingMonth(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs font-medium text-[#9E2A2B]">
          {error}
        </div>
      )}

      <section aria-label="Bank Reconciliation Statement" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden">
        <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
              Bank Reconciliation (BRS) — Bank, UPI &amp; NetBanking
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Compare Atlas Trails Book Balance against Cleared Bank Statement Balance
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-[11px] text-[#6E5649] block">Bank Book Balance</span>
              <span className="font-mono tabular-nums text-base font-bold text-[#2C1A15]">
                {formatINR(bankBook.closingBookBalance)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#6E5649] block">Cleared Bank Balance</span>
              <span className="font-mono tabular-nums text-base font-bold text-[#2E6F40]">
                {formatINR(bankBook.clearedBalance)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#6E5649] block">Uncleared Difference</span>
              <span
                className={`font-mono tabular-nums text-base font-bold ${
                  Math.abs(bankBook.unclearedDelta) < 0.01 ? 'text-[#6E5649]' : 'text-[#B4690E]'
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
              <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Voucher #</th>
                <th className="py-3 px-4">Party &amp; Narration</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Bank Dr / Cr</th>
                <th className="py-3 px-4 text-right">Statement Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
              {bankBook.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-[#6E5649]">
                    No Bank, UPI, NetBanking, or Card vouchers posted yet.
                  </td>
                </tr>
              ) : (
                bankBook.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5ECE0]/45">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                      {r.date}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#2C1A15] whitespace-nowrap">
                      {r.voucherNumber}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-[#2C1A15] block">{r.counterAccount}</span>
                      <span className="text-[#6E5649]">{r.particulars}</span>
                    </td>
                    <td className="py-2.5 px-4 text-[#6E5649] whitespace-nowrap">{r.mode}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      {r.debit > 0 ? (
                        <span className="text-[#2E6F40]">+{formatINR(r.debit)} Dr</span>
                      ) : (
                        <span className="text-[#9E2A2B]">-{formatINR(r.credit)} Cr</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {isAdmin ? (
                        <button
                          type="button"
                          disabled={togglingId === r.id}
                          onClick={() => handleToggleReconcile(r.id, !r.reconciled)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                            r.reconciled
                              ? 'bg-[#EAF4EC] border-[#C8E2CE] text-[#2E6F40] hover:bg-[#DCEEE0]'
                              : 'bg-[#FEF5E7] border-[#F3DCB8] text-[#B4690E] hover:bg-[#FCECD2]'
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
                        <span className={`font-semibold ${r.reconciled ? 'text-[#2E6F40]' : 'text-[#B4690E]'}`}>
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

      <section aria-label="Month-End Period Lock" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
              Month-End Accounting Period Lock
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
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
                className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs font-mono text-[#2C1A15]"
              />
              <button
                type="button"
                disabled={lockingMonth || !monthInput}
                onClick={() => handlePeriodLock(monthInput, !lockedMonths.includes(monthInput))}
                className="h-9 px-3.5 rounded-xl bg-[#8E352E] hover:bg-[#742A24] text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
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
            <span className="text-xs text-[#6E5649]">All accounting months are currently open.</span>
          ) : (
            lockedMonths.map((m) => (
              <div
                key={m}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F5ECE0] border border-[#E4D5C3] text-xs font-mono font-semibold text-[#2C1A15]"
              >
                <Lock className="w-3.5 h-3.5 text-[#B4690E]" aria-hidden="true" />
                <span>{m}</span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handlePeriodLock(m, false)}
                    aria-label={`Unlock ${m}`}
                    className="text-[#6E5649] hover:text-[#2C1A15] cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <section aria-label="Accounting Audit Trail" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden">
        <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
              Immutable Audit Log ({auditLogs.length})
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Chronological read-only trail of every voucher, bill payment, salary change, BRS update, and AI execution.
            </p>
          </div>

          <input
            type="search"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter by actor, voucher, or action..."
            className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] w-full sm:w-64 focus:outline-none focus:border-[#C45D28]"
          />
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0] text-[11px] font-semibold uppercase tracking-wide text-[#6E5649] sticky top-0">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Logged By</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#6E5649]">
                    No audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F5ECE0]/45">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                      {log.timestamp.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-[#2C1A15] whitespace-nowrap">
                      {log.actorName}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#8E352E] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#6E5649] whitespace-nowrap">
                      {log.reference ?? '—'}
                    </td>
                    <td className="py-2.5 px-4 text-[#6E5649]">{log.details}</td>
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
