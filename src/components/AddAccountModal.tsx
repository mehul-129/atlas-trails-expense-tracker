import React, { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import type { AccountHolder, AccountRole, SalaryRecord } from '../lib/types.ts';

interface AddAccountModalProps {
  token: string;
  onClose: () => void;
  onAccountCreated: (account: AccountHolder, salary: SalaryRecord) => void;
}

export function AddAccountModal({
  token,
  onClose,
  onAccountCreated,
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
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          name: name.trim(),
          designation: designation.trim(),
          email: email.trim(),
          role,
          initialSalary: parsedSalary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not add company account.');
        return;
      }
      onAccountCreated(data.account, data.salary);
      onClose();
    } catch {
      setError('Network error while adding company account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-account-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="add-account-modal-title" className="font-display text-lg font-bold text-slate-900">
              Add Company Account
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Creates a dedicated ledger statement, account switcher profile, and locked payroll entry.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add account modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Full / Display Name
              </label>
              <input
                id="acc-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mehul"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>

            <div>
              <label htmlFor="acc-designation" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Designation / Role Title
              </label>
              <input
                id="acc-designation"
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Operations Manager"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Company Email (Optional)
              </label>
              <input
                id="acc-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. mehul@atlastrails.in"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="acc-salary" className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              Access Permission
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('member')}
                className={`py-2.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer text-left ${
                  role === 'member'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Account Holder (View-Only)
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`py-2.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer text-left ${
                  role === 'admin'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Admin (Full Edit Access)
              </button>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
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
