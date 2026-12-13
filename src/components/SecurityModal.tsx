import React, { useState } from 'react';
import { Landmark, RotateCcw, X } from 'lucide-react';
import type { AccountHolder, LedgerTransaction, SalaryRecord } from '../lib/types.ts';

interface SecurityModalProps {
  accounts: AccountHolder[];
  currentUser: AccountHolder;
  openingBalance: number;
  token: string;
  onClose: () => void;
  onOpeningBalanceUpdated: (nextBalance: number) => void;
  onResetDemo: (payload: {
    openingBalance: number;
    transactions: LedgerTransaction[];
    salaries: SalaryRecord[];
  }) => void;
}

export function SecurityModal({
  currentUser,
  openingBalance,
  token,
  onClose,
  onOpeningBalanceUpdated,
  onResetDemo,
}: SecurityModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const [bankOpening, setBankOpening] = useState(String(openingBalance));

  const [savingBank, setSavingBank] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleUpdateOpeningBalance(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const num = Number(bankOpening);
    if (!Number.isFinite(num) || num < 0) {
      setMessage({ type: 'err', text: 'Opening balance must be ₹0 or greater.' });
      return;
    }
    setSavingBank(true);
    try {
      const res = await fetch('/api/company/opening-balance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ openingBalance: num }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error ?? 'Could not update opening balance.' });
        return;
      }
      onOpeningBalanceUpdated(data.openingBalance);
      setMessage({ type: 'ok', text: 'Company opening cash balance updated.' });
    } catch {
      setMessage({ type: 'err', text: 'Network error while updating opening balance.' });
    } finally {
      setSavingBank(false);
    }
  }

  async function handleRestoreDemo() {
    setMessage(null);
    setRestoring(true);
    try {
      const res = await fetch('/api/accounting/reset-demo', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error ?? 'Failed to restore sample records.' });
        return;
      }
      onResetDemo(data);
      setBankOpening(String(data.openingBalance));
      setMessage({ type: 'ok', text: 'All transactions cleared and cash balance reset to ₹0.' });
    } catch {
      setMessage({ type: 'err', text: 'Network error while resetting ledger.' });
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="security-modal-title" className="font-display text-lg font-bold text-slate-900">
              Company Cash &amp; Ledger Settings
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Active account: {currentUser.name} ({currentUser.designation})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {message && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs font-medium ${
                message.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {message.text}
            </div>
          )}

          {isAdmin ? (
            <>
              <form onSubmit={handleUpdateOpeningBalance} className="space-y-3">
                <label
                  htmlFor="sec-opening-balance"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Company Opening Cash Balance (₹ INR)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="sec-opening-balance"
                    type="number"
                    min="0"
                    step="1"
                    value={bankOpening}
                    onChange={(e) => setBankOpening(e.target.value)}
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingBank}
                    className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{savingBank ? 'Saving...' : 'Save Balance'}</span>
                  </button>
                </div>
              </form>

              <div className="pt-5 border-t border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-800">Reset Accounting Ledger</p>
                  <p className="text-xs text-slate-500">
                    Clear all transactions, reset opening cash to ₹0, and reset all company accounts to ₹0 salary.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={handleRestoreDemo}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{restoring ? 'Resetting...' : 'Reset Ledger'}</span>
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-600">
              Switch active account to an Admin (such as <strong>Nitin</strong> or <strong>Ritika</strong>) in the sidebar to edit the company opening cash balance or reset the ledger.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
