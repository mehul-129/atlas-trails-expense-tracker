import React, { useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Lock, Plus, X } from 'lucide-react';
import { formatINR } from '../lib/finance.ts';
import type { AccountHolder, SalaryRecord } from '../lib/types.ts';

interface SalaryManagementViewProps {
  salaries: SalaryRecord[];
  currentUser: AccountHolder;
  token: string;
  onSalaryAdded: (salary: SalaryRecord) => void;
  onSalaryRevised: (salary: SalaryRecord) => void;
}

export function SalaryManagementView({
  salaries,
  currentUser,
  token,
  onSalaryAdded,
  onSalaryRevised,
}: SalaryManagementViewProps) {
  const isAdmin = currentUser.role === 'admin';

  // Add one-time locked salary form
  const [employeeName, setEmployeeName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [initialSalary, setInitialSalary] = useState('');
  const [adding, setAdding] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Revision modal state
  const [revisingTarget, setRevisingTarget] = useState<SalaryRecord | null>(null);
  const [direction, setDirection] = useState<'increment' | 'decrement'>('increment');
  const [deltaAmount, setDeltaAmount] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [revising, setRevising] = useState(false);
  const [revError, setRevError] = useState<string | null>(null);

  // Expand revision log
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const totalMonthlyPayroll = useMemo(
    () => salaries.reduce((sum, s) => sum + (s.currentSalary || 0), 0),
    [salaries],
  );

  async function handleCreateSalary(e: React.FormEvent) {
    e.preventDefault();
    setFormMsg(null);

    if (!employeeName.trim()) {
      setFormMsg({ type: 'err', text: 'Employee name is required.' });
      return;
    }
    if (!roleTitle.trim()) {
      setFormMsg({ type: 'err', text: 'Role / Designation is required.' });
      return;
    }
    const num = Number(initialSalary);
    if (!Number.isFinite(num) || num < 0) {
      setFormMsg({ type: 'err', text: 'Initial salary must be ₹0 or greater.' });
      return;
    }

    setAdding(true);
    try {
      const res = await fetch('/api/salaries', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          employeeName: employeeName.trim(),
          roleTitle: roleTitle.trim(),
          initialSalary: num,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormMsg({ type: 'err', text: data.error ?? 'Could not save locked salary.' });
        return;
      }
      onSalaryAdded(data.salary);
      setEmployeeName('');
      setRoleTitle('');
      setInitialSalary('');
      setFormMsg({
        type: 'ok',
        text: `${data.salary.employeeName}'s initial monthly salary is saved and permanently locked.`,
      });
    } catch {
      setFormMsg({ type: 'err', text: 'Network error while saving salary.' });
    } finally {
      setAdding(false);
    }
  }

  async function handleSubmitRevision(e: React.FormEvent) {
    e.preventDefault();
    if (!revisingTarget) return;
    setRevError(null);

    const amt = Number(deltaAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setRevError('Enter an adjustment amount greater than ₹0.');
      return;
    }
    if (!effectiveDate) {
      setRevError('Effective date is required.');
      return;
    }
    if (!reason.trim()) {
      setRevError('Reason / Revision note is required.');
      return;
    }

    setRevising(true);
    try {
      const res = await fetch(`/api/salaries/${revisingTarget.id}/revise`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          direction,
          amount: amt,
          effectiveDate,
          reason: reason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRevError(data.error ?? 'Could not record salary revision.');
        return;
      }
      onSalaryRevised(data.salary);
      setExpandedId(data.salary.id);
      setRevisingTarget(null);
      setDeltaAmount('');
      setReason('');
    } catch {
      setRevError('Network error while recording salary revision.');
    } finally {
      setRevising(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Payroll Overview Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 block">
            Total Fixed Monthly Payroll
          </span>
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 block">
            {formatINR(totalMonthlyPayroll)}
          </span>
          <span className="text-xs text-slate-500 block">
            {salaries.length} locked payroll profiles
          </span>
        </div>

        <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3">
          <Lock className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-sm font-bold text-slate-900">
              One-Time Lock &amp; Audit-Safe Revision Rule
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Once a monthly salary is saved for the first time, it is permanently locked and cannot be overwritten or deleted. Company account holders default to ₹0 unless configured on creation, and any payroll change must be logged through <strong>Upgrade / Revise Salary (+/-)</strong> with an effective date and audit reason.
            </p>
          </div>
        </div>
      </section>

      {/* Admin One-Time Salary Registration */}
      {isAdmin ? (
        <section
          aria-label="Register new locked salary"
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Register Fixed Employee Salary (Locks on Save)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Set the initial monthly salary for a new staff member. Cannot be edited or deleted once saved.
            </p>
          </div>

          {formMsg && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs font-medium ${
                formMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {formMsg.text}
            </div>
          )}

          <form onSubmit={handleCreateSalary} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label htmlFor="sal-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Employee Name
              </label>
              <input
                id="sal-name"
                type="text"
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                placeholder="e.g. Vikram Rathore"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                required
              />
            </div>

            <div>
              <label htmlFor="sal-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Role / Designation
              </label>
              <input
                id="sal-role"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g. Fleet Coordinator"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                required
              />
            </div>

            <div>
              <label htmlFor="sal-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                Initial Monthly Salary (₹)
              </label>
              <input
                id="sal-amount"
                type="number"
                min="0"
                step="1"
                value={initialSalary}
                onChange={(e) => setInitialSalary(e.target.value)}
                placeholder="e.g. 22000"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm text-slate-900"
                required
              />
            </div>

            <button
              type="submit"
              disabled={adding}
              className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{adding ? 'Locking...' : 'Save & Lock Salary'}</span>
            </button>
          </form>
        </section>
      ) : (
        <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
          Read-only payroll view: Only Admins can register initial salaries or log formal +/- revisions.
        </div>
      )}

      {/* Payroll Roster Table */}
      <section
        aria-label="Salary and payroll roster"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="p-5 border-b border-slate-200">
          <h3 className="font-display text-base font-bold text-slate-900">
            Payroll Ledger &amp; Revision History
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Direct edit and delete actions are permanently disabled. Use Upgrade / Revise Salary (+/-) for any change.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Employee / Account Holder</th>
                <th className="py-3 px-4">Role / Designation</th>
                <th className="py-3 px-4 text-right">Initial Locked (₹)</th>
                <th className="py-3 px-4 text-right">Current Monthly (₹)</th>
                <th className="py-3 px-4">Lock Status</th>
                <th className="py-3 px-4 text-right">Revision Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {salaries.map((sal) => {
                const isExpanded = expandedId === sal.id;
                return (
                  <React.Fragment key={sal.id}>
                    <tr className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {sal.employeeName}
                        {sal.linkedAccountId && (
                          <span className="ml-2 text-[11px] font-normal text-slate-500">
                            · Company Account
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{sal.roleTitle}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatINR(sal.initialSalary)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatINR(sal.currentSalary)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                          <Lock className="w-3 h-3 text-slate-500" aria-hidden="true" />
                          Locked · {sal.revisions.length} revision{sal.revisions.length === 1 ? '' : 's'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {sal.revisions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : sal.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>History</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevisingTarget(sal);
                                setDirection('increment');
                                setDeltaAmount('');
                                setReason('');
                                setRevError(null);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                              <span>Upgrade / Revise Salary (+/-)</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && sal.revisions.length > 0 && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={6} className="px-6 py-4">
                          <div className="space-y-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
                              Revision History for {sal.employeeName}
                            </span>
                            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                              {sal.revisions.map((rev) => (
                                <div
                                  key={rev.id}
                                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="space-x-2">
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {rev.effectiveDate}
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums font-bold ${
                                        rev.deltaAmount >= 0 ? 'text-emerald-700' : 'text-red-700'
                                      }`}
                                    >
                                      {rev.deltaAmount >= 0 ? `+${formatINR(rev.deltaAmount)}` : formatINR(rev.deltaAmount)}
                                    </span>
                                    <span className="text-slate-700 font-medium">{rev.reason}</span>
                                  </div>
                                  <div className="font-mono tabular-nums text-slate-600">
                                    {formatINR(rev.previousSalary)} →{' '}
                                    <strong className="text-slate-900">{formatINR(rev.newSalary)}</strong>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Upgrade / Revise Salary Modal */}
      {revisingTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revise-salary-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="revise-salary-title" className="font-display text-base font-bold text-slate-900">
                  Upgrade / Revise Salary (+/-)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {revisingTarget.employeeName} · Current {formatINR(revisingTarget.currentSalary)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevisingTarget(null)}
                aria-label="Close salary revision modal"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRevision} className="p-6 space-y-4" noValidate>
              {revError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
                >
                  {revError}
                </div>
              )}

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Revision Type
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirection('increment')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                      direction === 'increment'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    + Increment
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('decrement')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                      direction === 'decrement'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    - Decrement
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rev-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                    Adjustment Amount (₹)
                  </label>
                  <input
                    id="rev-amount"
                    type="number"
                    min="1"
                    step="1"
                    value={deltaAmount}
                    onChange={(e) => setDeltaAmount(e.target.value)}
                    placeholder="e.g. 5000"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm text-slate-900"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="rev-date" className="block text-xs font-semibold text-slate-700 mb-1">
                    Effective Date
                  </label>
                  <input
                    id="rev-date"
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rev-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                  Reason / Audit Note
                </label>
                <input
                  id="rev-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Q4 fleet expansion increment"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  required
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRevisingTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revising}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer"
                >
                  {revising ? 'Logging Revision...' : 'Confirm Salary Revision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
