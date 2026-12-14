import React, { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { createCompanyAccountInDb } from '../lib/firestoreStore.ts';
import type { AccountHolder, AccountRole } from '../lib/types.ts';

interface AddAccountModalProps {
  ownerUid: string;
  actor: AccountHolder;
  existingAccounts: AccountHolder[];
  onClose: () => void;
}

export function AddAccountModal({
  ownerUid,
  actor,
  existingAccounts,
  onClose,
}: AddAccountModalProps) {
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AccountRole>('member');
  const [initialSalary, setInitialSalary] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Account holder name must be at least 2 characters.');
      return;
    }
    if (designation.trim().length < 2) {
      setError('Designation / Role title is required.');
      return;
    }
    const parsedSalary = initialSalary.trim() === '' ? 0 : Number(initialSalary);
    if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
      setError('Initial monthly salary must be ₹0 or greater.');
      return;
    }

    setSubmitting(true);
    try {
      await createCompanyAccountInDb({
        ownerUid,
        actor,
        existingAccounts,
        name: name.trim(),
        designation: designation.trim(),
        email: email.trim(),
        role,
        initialSalary: parsedSalary,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add company account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2C1A15]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-account-modal-title"
    >
      <div className="w-full max-w-lg bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4D5C3] bg-[#F5ECE0]/50 flex items-center justify-between">
          <div>
            <h2
              id="add-account-modal-title"
              className="font-serif text-lg font-semibold text-[#8E352E]"
            >
              Add Company Account
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Creates a dedicated ledger statement, account switcher profile, and locked payroll entry.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add account modal"
            className="p-2 rounded-xl text-[#6E5649] hover:text-[#2C1A15] hover:bg-[#F5ECE0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs text-[#9E2A2B] font-medium"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-name" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                Full / Display Name
              </label>
              <input
                id="acc-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mehul"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
                required
              />
            </div>

            <div>
              <label
                htmlFor="acc-designation"
                className="block text-xs font-semibold text-[#2C1A15] mb-1.5"
              >
                Designation / Role Title
              </label>
              <input
                id="acc-designation"
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Operations Manager"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-email" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                Company Email (Optional)
              </label>
              <input
                id="acc-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. mehul@atlastrails.in"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
              />
            </div>

            <div>
              <label htmlFor="acc-salary" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                Initial Monthly Salary (₹)
              </label>
              <input
                id="acc-salary"
                type="number"
                min="0"
                step="1"
                value={initialSalary}
                onChange={(e) => setInitialSalary(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] font-mono tabular-nums text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
              Access Permission
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('member')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer text-left transition-colors ${
                  role === 'member'
                    ? 'bg-[#8E352E] text-[#FFFDF9] border-[#8E352E]'
                    : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                }`}
              >
                Account Holder (View-Only)
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer text-left transition-colors ${
                  role === 'admin'
                    ? 'bg-[#C45D28] text-[#FFFDF9] border-[#C45D28]'
                    : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                }`}
              >
                Admin (Full Edit Access)
              </button>
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-[#E4D5C3]/70">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{submitting ? 'Adding Account...' : 'Create Company Account'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
