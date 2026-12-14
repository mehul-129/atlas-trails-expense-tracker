import React, { useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Lock, Plus, X } from 'lucide-react';
import { formatINR } from '../lib/finance.ts';
import { createSalaryInDb, reviseSalaryInDb } from '../lib/firestoreStore.ts';
import type { AccountHolder, SalaryRecord } from '../lib/types.ts';

interface SalaryManagementViewProps {
  salaries: SalaryRecord[];
  currentUser: AccountHolder;
  ownerUid: string;
}

export function SalaryManagementView({
  salaries,
  currentUser,
  ownerUid,
}: SalaryManagementViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [employeeName, setEmployeeName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [initialSalary, setInitialSalary] = useState('');
  const [adding, setAdding] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [revisingTarget, setRevisingTarget] = useState<SalaryRecord | null>(null);
  const [direction, setDirection] = useState<'increment' | 'decrement'>('increment');
  const [deltaAmount, setDeltaAmount] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [revising, setRevising] = useState(false);
  const [revError, setRevError] = useState<string | null>(null);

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
      const created = await createSalaryInDb({
        ownerUid,
        actor: currentUser,
        existingSalaries: salaries,
        employeeName: employeeName.trim(),
        roleTitle: roleTitle.trim(),
        initialSalary: num,
      });
      setEmployeeName('');
      setRoleTitle('');
      setInitialSalary('');
      setFormMsg({
        type: 'ok',
        text: `${created.employeeName}'s initial monthly salary is saved and permanently locked.`,
      });
    } catch (err) {
      setFormMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save locked salary.',
      });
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
      const updated = await reviseSalaryInDb({
        ownerUid,
        actor: currentUser,
        target: revisingTarget,
        direction,
        amount: amt,
        effectiveDate,
        reason: reason.trim(),
      });
      setExpandedId(updated.id);
      setRevisingTarget(null);
      setDeltaAmount('');
      setReason('');
    } catch (err) {
      setRevError(err instanceof Error ? err.message : 'Could not record salary revision.');
    } finally {
      setRevising(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E352E] block">
            Total Fixed Monthly Payroll
          </span>
          <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#2C1A15] block">
            {formatINR(totalMonthlyPayroll)}
          </span>
          <span className="text-xs text-[#6E5649] block">
            {salaries.length} locked payroll profiles
          </span>
        </div>

        <div className="md:col-span-2 bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 flex items-start gap-3">
          <span className="w-9 h-9 rounded-xl bg-[#8E352E]/10 text-[#8E352E] flex items-center justify-center shrink-0 mt-0.5">
            <Lock className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="font-serif text-base font-semibold text-[#8E352E]">
              One-Time Lock &amp; Audit-Safe Revision Rule
            </h2>
            <p className="text-xs text-[#6E5649] leading-relaxed">
              Once a monthly salary is saved for the first time, it is permanently locked and cannot be overwritten or deleted. Company account holders default to ₹0 unless configured on creation, and any payroll change must be logged through <strong className="text-[#2C1A15]">Upgrade / Revise Salary (+/-)</strong> with an effective date and audit reason.
            </p>
          </div>
        </div>
      </section>

      {isAdmin ? (
        <section
          aria-label="Register new locked salary"
          className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 space-y-4"
        >
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#8E352E]">
              Register Fixed Employee Salary (Locks on Save)
            </h3>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Set the initial monthly salary for a new staff member. Cannot be edited or deleted once saved.
            </p>
          </div>

          {formMsg && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs font-medium ${
                formMsg.type === 'ok'
                  ? 'bg-[#EAF4EC] border-[#C8E2CE] text-[#2E6F40]'
                  : 'bg-[#FBEAEA] border-[#F0C8C8] text-[#9E2A2B]'
              }`}
            >
              {formMsg.text}
            </div>
          )}

          <form onSubmit={handleCreateSalary} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label htmlFor="sal-name" className="block text-xs font-semibold text-[#2C1A15] mb-1">
                Employee Name
              </label>
              <input
                id="sal-name"
                type="text"
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                placeholder="e.g. Vikram Rathore"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
                required
              />
            </div>

            <div>
              <label htmlFor="sal-role" className="block text-xs font-semibold text-[#2C1A15] mb-1">
                Role / Designation
              </label>
              <input
                id="sal-role"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g. Fleet Coordinator"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
                required
              />
            </div>

            <div>
              <label htmlFor="sal-amount" className="block text-xs font-semibold text-[#2C1A15] mb-1">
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
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] font-mono tabular-nums text-sm text-[#2C1A15] focus:outline-none focus:border-[#C45D28]"
                required
              />
            </div>

            <button
              type="submit"
              disabled={adding}
              className="h-10 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{adding ? 'Locking...' : 'Save & Lock Salary'}</span>
            </button>
          </form>
        </section>
      ) : (
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl p-4 text-xs text-[#6E5649] shadow-atlas">
          Read-only payroll view: Only Admins can register initial salaries or log formal +/- revisions.
        </div>
      )}

      <section
        aria-label="Salary and payroll roster"
        className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden"
      >
        <div className="p-5 border-b border-[#E4D5C3]">
          <h3 className="font-serif text-lg font-semibold text-[#8E352E]">
            Payroll Ledger &amp; Revision History
          </h3>
          <p className="text-xs text-[#6E5649] mt-0.5">
            Direct edit and delete actions are permanently disabled. Use Upgrade / Revise Salary (+/-) for any change.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                <th className="py-3 px-4">Employee / Account Holder</th>
                <th className="py-3 px-4">Role / Designation</th>
                <th className="py-3 px-4 text-right">Initial Locked (₹)</th>
                <th className="py-3 px-4 text-right">Current Monthly (₹)</th>
                <th className="py-3 px-4">Lock Status</th>
                <th className="py-3 px-4 text-right">Revision Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
              {salaries.map((sal) => {
                const isExpanded = expandedId === sal.id;
                return (
                  <React.Fragment key={sal.id}>
                    <tr className="hover:bg-[#F5ECE0]/45 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-[#2C1A15] whitespace-nowrap">
                        {sal.employeeName}
                        {sal.linkedAccountId && (
                          <span className="ml-2 text-[11px] font-normal text-[#6E5649]">
                            · Company Account
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[#6E5649]">{sal.roleTitle}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                        {formatINR(sal.initialSalary)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#2C1A15] whitespace-nowrap">
                        {formatINR(sal.currentSalary)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5ECE0] border border-[#E4D5C3] text-[11px] font-medium text-[#2C1A15]">
                          <Lock className="w-3 h-3 text-[#8E352E]" aria-hidden="true" />
                          Locked · {sal.revisions.length} revision{sal.revisions.length === 1 ? '' : 's'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {sal.revisions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : sal.id)}
                              className="px-2.5 py-1.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-medium text-[#2C1A15] inline-flex items-center gap-1 cursor-pointer"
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
                              className="px-3 py-1.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                            >
                              <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                              <span>Upgrade / Revise Salary (+/-)</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && sal.revisions.length > 0 && (
                      <tr className="bg-[#F5ECE0]/45">
                        <td colSpan={6} className="px-6 py-4">
                          <div className="space-y-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8E352E] block">
                              Revision History for {sal.employeeName}
                            </span>
                            <div className="divide-y divide-[#E4D5C3]/70 border border-[#E4D5C3] rounded-xl bg-[#FFFDF9]">
                              {sal.revisions.map((rev) => (
                                <div
                                  key={rev.id}
                                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="space-x-2">
                                    <span className="font-mono tabular-nums text-[#6E5649]">
                                      {rev.effectiveDate}
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums font-bold ${
                                        rev.deltaAmount >= 0 ? 'text-[#2E6F40]' : 'text-[#9E2A2B]'
                                      }`}
                                    >
                                      {rev.deltaAmount >= 0
                                        ? `+${formatINR(rev.deltaAmount)}`
                                        : formatINR(rev.deltaAmount)}
                                    </span>
                                    <span className="text-[#2C1A15] font-medium">{rev.reason}</span>
                                  </div>
                                  <div className="font-mono tabular-nums text-[#6E5649]">
                                    {formatINR(rev.previousSalary)} →{' '}
                                    <strong className="text-[#2C1A15]">{formatINR(rev.newSalary)}</strong>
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

      {revisingTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#2C1A15]/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revise-salary-title"
        >
          <div className="w-full max-w-md bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E4D5C3] bg-[#F5ECE0]/50 flex items-center justify-between">
              <div>
                <h3 id="revise-salary-title" className="font-serif text-lg font-semibold text-[#8E352E]">
                  Upgrade / Revise Salary (+/-)
                </h3>
                <p className="text-xs text-[#6E5649] mt-0.5">
                  {revisingTarget.employeeName} · Current {formatINR(revisingTarget.currentSalary)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevisingTarget(null)}
                aria-label="Close salary revision modal"
                className="p-2 rounded-xl text-[#6E5649] hover:text-[#2C1A15] hover:bg-[#F5ECE0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitRevision} className="p-6 space-y-4" noValidate>
              {revError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs text-[#9E2A2B] font-medium"
                >
                  {revError}
                </div>
              )}

              <div>
                <span className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                  Revision Type
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirection('increment')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      direction === 'increment'
                        ? 'bg-[#2E6F40] text-[#FFFDF9] border-[#2E6F40]'
                        : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3]'
                    }`}
                  >
                    + Increment
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('decrement')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      direction === 'decrement'
                        ? 'bg-[#9E2A2B] text-[#FFFDF9] border-[#9E2A2B]'
                        : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3]'
                    }`}
                  >
                    - Decrement
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rev-amount" className="block text-xs font-semibold text-[#2C1A15] mb-1">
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
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] font-mono tabular-nums text-sm text-[#2C1A15]"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="rev-date" className="block text-xs font-semibold text-[#2C1A15] mb-1">
                    Effective Date
                  </label>
                  <input
                    id="rev-date"
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15]"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rev-reason" className="block text-xs font-semibold text-[#2C1A15] mb-1">
                  Reason / Audit Note
                </label>
                <input
                  id="rev-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Q4 fleet expansion increment"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15]"
                  required
                />
              </div>

              <div className="pt-3 border-t border-[#E4D5C3]/70 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRevisingTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revising}
                  className="px-4 py-2 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] cursor-pointer shadow-xs"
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
