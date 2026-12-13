import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type AccountHolder,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
} from '../lib/types.ts';

interface EntryModalProps {
  accounts: AccountHolder[];
  currentUser: AccountHolder;
  token: string;
  initialAccountId?: string;
  initialType?: LedgerEntryType;
  isAdjustmentMode?: boolean;
  onClose: () => void;
  onCreated: (tx: LedgerTransaction) => void;
}

export function EntryModal({
  accounts,
  currentUser,
  token,
  initialAccountId,
  initialType = 'given',
  isAdjustmentMode = false,
  onClose,
  onCreated,
}: EntryModalProps) {
  const today = new Date().toISOString().slice(0, 10);

  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(initialAccountId ?? currentUser.id);
  const [type, setType] = useState<LedgerEntryType>(initialType);
  const [category, setCategory] = useState(
    isAdjustmentMode
      ? 'Balance Adjustment'
      : initialType === 'revenue'
        ? 'Trip Bookings'
        : initialType === 'taken'
          ? 'Company Float'
          : EXPENSE_CATEGORIES[0],
  );
  const [payee, setPayee] = useState(
    isAdjustmentMode
      ? 'Manual Balance Adjustment'
      : initialType === 'taken'
        ? 'Atlas Trails Company Account'
        : '',
  );
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [description, setDescription] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [aiFilling, setAiFilling] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAiQuickFill() {
    setError(null);
    if (aiNote.trim().length < 3) {
      setError('Type a short note or receipt line for Smart AI to fill the form.');
      return;
    }
    setAiFilling(true);
    try {
      const res = await fetch('/api/ai/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          prompt: aiNote.trim(),
          autoApply: false,
          mode: 'single_entry',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Smart AI could not parse this entry.');
        return;
      }
      const txAction = Array.isArray(data.actions)
        ? data.actions.find((a: { kind?: string }) => a.kind === 'create_transaction')
        : null;
      if (!txAction) {
        setError('Smart AI could not detect a transaction in that note. Try including amount and payee.');
        return;
      }
      if (txAction.date) setDate(String(txAction.date));
      if (txAction.type && ['taken', 'given', 'expense', 'revenue'].includes(txAction.type)) {
        setType(txAction.type);
      }
      if (txAction.accountName) {
        const matched = accounts.find(
          (a) =>
            a.name.toLowerCase() === String(txAction.accountName).toLowerCase() ||
            a.id.toLowerCase() === String(txAction.accountName).toLowerCase(),
        );
        if (matched) setAccountId(matched.id);
      }
      if (txAction.amount) setAmount(String(txAction.amount));
      if (txAction.category) setCategory(String(txAction.category));
      if (txAction.paymentMode && PAYMENT_MODES.includes(txAction.paymentMode)) {
        setPaymentMode(txAction.paymentMode);
      }
      if (txAction.payee) setPayee(String(txAction.payee));
      if (txAction.description) setDescription(String(txAction.description));
    } catch {
      setError('Network error while running Smart AI quick fill.');
    } finally {
      setAiFilling(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const num = Number(amount);
    if (!date) {
      setError('Date is required.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!payee.trim()) {
      setError('Payee / Where Spent is required.');
      return;
    }
    if (!description.trim()) {
      setError('Remarks / Notes are required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          date,
          accountId,
          type,
          category: category.trim() || 'Office & Misc.',
          payee: payee.trim(),
          amount: num,
          paymentMode,
          description: description.trim(),
          isAdjustment: isAdjustmentMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not save entry.');
        return;
      }
      onCreated(data.transaction);
      onClose();
    } catch {
      setError('Network error while saving entry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="entry-modal-title" className="font-display text-lg font-bold text-slate-900">
              {isAdjustmentMode ? 'Quick +/- Balance Adjustment' : 'Record Accounting Entry'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAdjustmentMode
                ? 'Add a one-time + Taken or - Given/Spent balance adjustment cleanly.'
                : 'Log company inflow, money taken, or vendor/UPI/NetBanking/Cash spend.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entry modal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[85vh] overflow-y-auto" noValidate>
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          {!isAdjustmentMode && (
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
              <label htmlFor="entry-ai-note" className="block text-[11px] font-semibold text-slate-700">
                Smart AI Quick Fill (Optional)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="entry-ai-note"
                  type="text"
                  value={aiNote}
                  onChange={(e) => setAiNote(e.target.value)}
                  placeholder="e.g. Amit paid 3200 cash to Solang Cab for Spiti pickup"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  disabled={aiFilling}
                  onClick={handleAiQuickFill}
                  className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>{aiFilling ? 'Filling...' : 'AI Fill'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Type selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              {isAdjustmentMode ? 'Adjustment Direction (+/-)' : 'Entry Type'}
            </span>
            {isAdjustmentMode ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setType('taken')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    type === 'taken'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  + Taken from Company
                </button>
                <button
                  type="button"
                  onClick={() => setType('given')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    type === 'given'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  - Returned / Spent for Co.
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'given', label: 'Spent / Given for Co.' },
                    { id: 'taken', label: 'Taken from Company' },
                    { id: 'revenue', label: 'Company Revenue' },
                    { id: 'expense', label: 'Direct Co. Expense' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setType(item.id);
                      if (item.id === 'taken') {
                        setCategory('Company Float');
                        if (!payee) setPayee('Atlas Trails Company Account');
                      } else if (item.id === 'revenue') {
                        setCategory('Trip Bookings');
                        if (payee === 'Atlas Trails Company Account') setPayee('');
                      } else {
                        if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
                          setCategory(EXPENSE_CATEGORIES[0]);
                        }
                        if (payee === 'Atlas Trails Company Account') setPayee('');
                      }
                    }}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer text-left ${
                      type === item.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="entry-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Date
              </label>
              <input
                id="entry-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>

            <div>
              <label htmlFor="entry-account" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Account Holder
              </label>
              <select
                id="entry-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.designation})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="entry-amount" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Amount (₹ INR)
              </label>
              <input
                id="entry-amount"
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 15000"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>

            <div>
              <label htmlFor="entry-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Category
              </label>
              {type === 'given' || type === 'expense' ? (
                <select
                  id="entry-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="Balance Adjustment">Balance Adjustment</option>
                </select>
              ) : (
                <input
                  id="entry-category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  required
                />
              )}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              Payment Mode
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMode(m)}
                  className={`h-9 px-2 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    paymentMode === m
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="entry-payee" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Vendor / Payee / Where Spent
            </label>
            <input
              id="entry-payee"
              type="text"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              placeholder="e.g. Kaza Eco Lodge or HP Petrol Pump"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              required
            />
          </div>

          <div>
            <label htmlFor="entry-remarks" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Remarks / Notes
            </label>
            <input
              id="entry-remarks"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Invoice #312 or manual settlement note"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              required
            />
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
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
            >
              {submitting ? 'Saving...' : isAdjustmentMode ? 'Save Adjustment' : 'Save Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
