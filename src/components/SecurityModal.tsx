import React, { useEffect, useState } from 'react';
import { AlertTriangle, DatabaseZap, Landmark, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { resetWorkspaceLedgerInDb, updateOpeningBalanceInDb } from '../lib/firestoreStore.ts';
import type { AccountHolder, BillRecord, LedgerTransaction, SalaryRecord } from '../lib/types.ts';

interface SecurityModalProps {
  currentUser: AccountHolder;
  ownerUid: string;
  workspaceExists: boolean;
  openingBalance: number;
  transactions: LedgerTransaction[];
  bills: BillRecord[];
  salaries: SalaryRecord[];
  onWipeAllDatabaseData: () => Promise<number>;
  onRestoreDefaultWorkspace: () => Promise<void>;
  onClose: () => void;
}

export function SecurityModal({
  currentUser,
  ownerUid,
  workspaceExists,
  openingBalance,
  transactions,
  bills,
  salaries,
  onWipeAllDatabaseData,
  onRestoreDefaultWorkspace,
  onClose,
}: SecurityModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const [bankOpening, setBankOpening] = useState(String(openingBalance));

  const [savingBank, setSavingBank] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipingDb, setWipingDb] = useState(false);
  const [initializingDb, setInitializingDb] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setBankOpening(String(openingBalance));
  }, [openingBalance]);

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
      await updateOpeningBalanceInDb({
        ownerUid,
        actor: currentUser,
        openingBalance: num,
      });
      setMessage({ type: 'ok', text: 'Company opening cash balance saved to Firestore.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update opening balance.',
      });
    } finally {
      setSavingBank(false);
    }
  }

  async function handleResetLedger() {
    setMessage(null);
    setRestoring(true);
    try {
      await resetWorkspaceLedgerInDb({
        ownerUid,
        actor: currentUser,
        transactions,
        bills,
        salaries,
      });
      setBankOpening('0');
      setConfirmReset(false);
      setMessage({ type: 'ok', text: 'All vouchers/bills cleared and cash balance reset to ₹0.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset ledger.',
      });
    } finally {
      setRestoring(false);
    }
  }

  async function handleWipeAllDatabase() {
    setMessage(null);
    setWipingDb(true);
    try {
      const count = await onWipeAllDatabaseData();
      setBankOpening('0');
      setConfirmWipe(false);
      setMessage({
        type: 'ok',
        text: `Deleted ${count} document(s) across all collections. Firestore database is now empty.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete all info from database.',
      });
    } finally {
      setWipingDb(false);
    }
  }

  async function handleRestoreDefaults() {
    setMessage(null);
    setInitializingDb(true);
    try {
      await onRestoreDefaultWorkspace();
      setMessage({
        type: 'ok',
        text: 'Default 4 accounts (Nitin, Rahul, Ritika, Amit) restored in Firestore.',
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to restore default workspace.',
      });
    } finally {
      setInitializingDb(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2C1A15]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
    >
      <div className="w-full max-w-lg bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E4D5C3] bg-[#F5ECE0]/50 flex items-center justify-between shrink-0">
          <div>
            <h2
              id="security-modal-title"
              className="font-serif text-lg font-semibold text-[#8E352E]"
            >
              Company Cash &amp; Workspace Settings
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Active: {currentUser.name} ({isAdmin ? 'Admin' : 'View-Only'})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-2 rounded-xl text-[#6E5649] hover:text-[#2C1A15] hover:bg-[#F5ECE0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {message && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs font-medium ${
                message.type === 'ok'
                  ? 'bg-[#EAF4EC] border-[#C8E2CE] text-[#2E6F40]'
                  : 'bg-[#FBEAEA] border-[#F0C8C8] text-[#9E2A2B]'
              }`}
            >
              {message.text}
            </div>
          )}

          {isAdmin ? (
            <>
              {workspaceExists ? (
                <>
                  <form onSubmit={handleUpdateOpeningBalance} className="space-y-2.5">
                    <label
                      htmlFor="sec-opening-balance"
                      className="block text-xs font-semibold text-[#2C1A15]"
                    >
                      Company Opening Cash / Bank Balance (₹ INR)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="sec-opening-balance"
                        type="number"
                        min="0"
                        step="1"
                        value={bankOpening}
                        onChange={(e) => setBankOpening(e.target.value)}
                        className="flex-1 h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] font-mono tabular-nums text-sm text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
                      />
                      <button
                        type="submit"
                        disabled={savingBank}
                        className="h-10 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                      >
                        <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingBank ? 'Saving...' : 'Save Balance'}</span>
                      </button>
                    </div>
                  </form>

                  <div className="pt-5 border-t border-[#E4D5C3] space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[#2C1A15]">Reset Accounting Ledger</p>
                        <p className="text-xs text-[#6E5649]">
                          Clear all vouchers and bills, reset opening balance to ₹0, and keep accounts.
                        </p>
                      </div>
                      {!confirmReset ? (
                        <button
                          type="button"
                          onClick={() => setConfirmReset(true)}
                          className="px-3 py-2 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/70 hover:bg-[#F5ECE0] text-xs font-medium text-[#2C1A15] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reset Ledger</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmReset(false)}
                            className="px-2.5 py-1.5 rounded-xl border border-[#E4D5C3] text-xs font-medium text-[#6E5649] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={handleResetLedger}
                            className="px-3 py-1.5 rounded-xl bg-[#9E2A2B] hover:bg-[#7F2021] text-xs font-semibold text-[#FFFDF9] cursor-pointer"
                          >
                            {restoring ? 'Resetting...' : 'Confirm Reset'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-xl bg-[#F5ECE0]/70 border border-[#E4D5C3] space-y-3">
                  <div>
                    <p className="text-xs font-bold text-[#2C1A15]">Database Is Currently Empty</p>
                    <p className="text-xs text-[#6E5649] mt-0.5">
                      No workspace, account, voucher, bill, or salary documents remain in Firestore. You can add a fresh account from Ledgers or restore the default 4 company accounts.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={initializingDb}
                    onClick={() => void handleRestoreDefaults()}
                    className="h-9 px-3.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{initializingDb ? 'Restoring...' : 'Restore Default 4 Accounts'}</span>
                  </button>
                </div>
              )}

              <div className="pt-5 border-t border-[#F0C8C8] space-y-3">
                <div className="p-4 rounded-xl bg-[#FBEAEA]/70 border border-[#F0C8C8] space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#9E2A2B] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-bold text-[#9E2A2B]">
                        Delete All Info from Database
                      </p>
                      <p className="text-[11px] text-[#6E5649] mt-0.5 leading-relaxed">
                        Permanently deletes every document in Firestore (transactions, bills, salaries, accounts, contacts, audit logs, and workspace config).
                      </p>
                    </div>
                  </div>

                  {!confirmWipe ? (
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(true)}
                      className="h-9 px-3.5 rounded-xl border border-[#E2A5A5] bg-[#FFFDF9] hover:bg-[#FBEAEA] text-xs font-semibold text-[#9E2A2B] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <DatabaseZap className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete All Info from Database</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmWipe(false)}
                        className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs font-medium text-[#6E5649] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={wipingDb}
                        onClick={() => void handleWipeAllDatabase()}
                        className="h-9 px-3.5 rounded-xl bg-[#9E2A2B] hover:bg-[#7F2021] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{wipingDb ? 'Deleting Everything...' : 'Confirm Delete All DB Data'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#6E5649]">
              You are currently viewing as a Member (View-Only). Switch to an Admin account (Nitin or Ritika) in the sidebar to manage balances, reset the ledger, or delete database records.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
