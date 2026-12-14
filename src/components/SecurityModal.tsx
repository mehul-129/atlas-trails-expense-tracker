import React, { useEffect, useState } from 'react';
import { Landmark, MailPlus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  createWorkspaceInviteInDb,
  deleteWorkspaceInviteInDb,
  listWorkspaceInvitesFromDb,
  resetWorkspaceLedgerInDb,
  updateOpeningBalanceInDb,
  type WorkspaceInviteRecord,
} from '../lib/firestoreStore.ts';
import type {
  AccountHolder,
  AccountRole,
  BillRecord,
  LedgerTransaction,
  SalaryRecord,
} from '../lib/types.ts';

interface SecurityModalProps {
  accounts: AccountHolder[];
  currentUser: AccountHolder;
  ownerUid: string;
  userEmail: string;
  openingBalance: number;
  transactions: LedgerTransaction[];
  bills: BillRecord[];
  salaries: SalaryRecord[];
  onClose: () => void;
}

export function SecurityModal({
  accounts,
  currentUser,
  ownerUid,
  userEmail,
  openingBalance,
  transactions,
  bills,
  salaries,
  onClose,
}: SecurityModalProps) {
  const isAdmin = currentUser.role === 'admin';
  const [bankOpening, setBankOpening] = useState(String(openingBalance));

  const [invites, setInvites] = useState<WorkspaceInviteRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<AccountRole>('member');
  const [inviteAccountId, setInviteAccountId] = useState(accounts[0]?.id ?? 'nitin');
  const [addingInvite, setAddingInvite] = useState(false);

  const [savingBank, setSavingBank] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setBankOpening(String(openingBalance));
  }, [openingBalance]);

  useEffect(() => {
    if (!isAdmin) return;
    listWorkspaceInvitesFromDb()
      .then(setInvites)
      .catch(() => {
        // ignore non-fatal list error
      });
  }, [isAdmin]);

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

  async function handleAddInvite(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!inviteEmail.trim()) {
      setMessage({ type: 'err', text: 'Enter the team member Google email address.' });
      return;
    }
    setAddingInvite(true);
    try {
      const created = await createWorkspaceInviteInDb({
        ownerUid,
        actor: currentUser,
        email: inviteEmail.trim(),
        role: inviteRole,
        linkedAccountId: inviteAccountId,
      });
      setInvites((prev) => [created, ...prev]);
      setInviteEmail('');
      setMessage({
        type: 'ok',
        text: `Authorized ${created.email} (${created.role}) to sign in with Google.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not authorize Google email.',
      });
    } finally {
      setAddingInvite(false);
    }
  }

  async function handleDeleteInvite(inviteId: string) {
    setMessage(null);
    try {
      await deleteWorkspaceInviteInDb(inviteId);
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to revoke invite.',
      });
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
              Signed in: {userEmail} · Active: {currentUser.name}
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

              {/* Team Google Sign-In Invites */}
              <div className="pt-5 border-t border-[#E4D5C3] space-y-3">
                <div>
                  <h3 className="text-xs font-bold text-[#2C1A15]">
                    Authorize Team Google Accounts
                  </h3>
                  <p className="text-[11px] text-[#6E5649] mt-0.5">
                    Invite Nitin, Ritika, Rahul, Amit, or staff Google emails to sign in to Atlas Trails.
                  </p>
                </div>

                <form onSubmit={handleAddInvite} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      aria-label="Google email to invite"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="member@gmail.com"
                      className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Invited user role"
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as AccountRole)}
                        className="h-9 px-2 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
                      >
                        <option value="member">View Only</option>
                        <option value="admin">Admin</option>
                      </select>
                      <select
                        aria-label="Linked company account"
                        value={inviteAccountId}
                        onChange={(e) => setInviteAccountId(e.target.value)}
                        className="h-9 px-2 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={addingInvite}
                    className="h-9 px-3.5 rounded-xl bg-[#8E352E] hover:bg-[#742A24] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MailPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{addingInvite ? 'Adding...' : 'Authorize Google Email'}</span>
                  </button>
                </form>

                {invites.length > 0 && (
                  <div className="border border-[#E4D5C3] rounded-xl divide-y divide-[#E4D5C3]/60 max-h-36 overflow-y-auto bg-[#FFFDF9]">
                    {invites.map((inv) => (
                      <div
                        key={inv.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-[#2C1A15] block truncate">
                            {inv.email}
                          </span>
                          <span className="text-[11px] text-[#6E5649]">
                            {inv.role === 'admin' ? 'Admin' : 'View-Only'} · Linked: {inv.linkedAccountId}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteInvite(inv.id)}
                          aria-label={`Remove invite for ${inv.email}`}
                          className="p-1.5 rounded-lg text-[#6E5649] hover:text-[#9E2A2B] hover:bg-[#FBEAEA] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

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
            <p className="text-xs text-[#6E5649]">
              You are signed in with view-only workspace access. Ask an Atlas Trails Admin to adjust opening balances or authorize team members.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
