import React, { useState } from 'react';
import { Banknote, ChevronDown, ChevronUp, CreditCard, Landmark, Smartphone, Sparkles, X } from 'lucide-react';
import { createTransactionInDb } from '../lib/firestoreStore.ts';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type AccountHolder,
  type GstRate,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
  type SalaryRecord,
} from '../lib/types.ts';

interface EntryModalProps {
  accounts: AccountHolder[];
  currentUser: AccountHolder;
  ownerUid: string;
  existingTransactions: LedgerTransaction[];
  lockedMonths: string[];
  openingBalance: number;
  salaries: SalaryRecord[];
  initialAccountId?: string;
  initialType?: LedgerEntryType;
  initialAmount?: string;
  initialPayee?: string;
  initialDescription?: string;
  isAdjustmentMode?: boolean;
  onClose: () => void;
}

const QUICK_CATEGORIES = [
  'Hotel & Stays',
  'Transport & Fuel',
  'Food & Meals',
  'Permits & Tickets',
  'Vendor / Guide Fees',
  'Office & Admin',
] as const;

const MODE_META: Record<PaymentMode, React.ComponentType<{ className?: string }>> = {
  UPI: Smartphone,
  NetBanking: Landmark,
  Cash: Banknote,
  'Card / Other': CreditCard,
};

export function EntryModal({
  accounts,
  currentUser,
  ownerUid,
  existingTransactions,
  lockedMonths,
  openingBalance,
  salaries,
  initialAccountId,
  initialType = 'given',
  initialAmount = '',
  initialPayee,
  initialDescription,
  isAdjustmentMode = false,
  onClose,
}: EntryModalProps) {
  const today = new Date().toISOString().slice(0, 10);

  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(initialAccountId ?? currentUser.id);
  const [type, setType] = useState<LedgerEntryType>(initialType);
  const [category, setCategory] = useState(
    isAdjustmentMode
      ? 'Balance Adjustment'
      : initialType === 'revenue'
        ? 'Tour Packages Revenue'
        : initialType === 'taken'
          ? 'Company Float'
          : EXPENSE_CATEGORIES[0],
  );
  const [payee, setPayee] = useState(
    initialPayee ??
      (isAdjustmentMode
        ? 'Manual Balance Adjustment'
        : initialType === 'taken'
          ? 'Atlas Trails Company Account'
          : ''),
  );
  const [amount, setAmount] = useState(initialAmount);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [description, setDescription] = useState(initialDescription ?? '');
  const [showGstFields, setShowGstFields] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [gstRate, setGstRate] = useState<GstRate>(0);
  const [isGstInclusive, setIsGstInclusive] = useState(true);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [partyGstin, setPartyGstin] = useState('');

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
          'X-Atlas-Account': currentUser.id,
        },
        body: JSON.stringify({
          prompt: aiNote.trim(),
          autoApply: false,
          stateless: true,
          mode: 'single_entry',
          actor: currentUser,
          store: {
            accounts,
            openingBalance,
            transactions: existingTransactions,
            salaries,
            lockedMonths,
          },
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
      await createTransactionInDb({
        ownerUid,
        actor: currentUser,
        accounts,
        existingTransactions,
        lockedMonths,
        input: {
          date,
          accountId,
          type,
          category: category.trim() || 'Office & Admin',
          payee: payee.trim(),
          amount: num,
          paymentMode,
          description: description.trim(),
          isAdjustment: isAdjustmentMode,
          gstRate,
          isGstInclusive,
          invoiceNumber: invoiceNumber.trim() || undefined,
          partyGstin: partyGstin.trim() || undefined,
        },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save entry to database.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2C1A15]/45 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-[#FFFDF9] border-l border-[#E4D5C3] shadow-atlas-lg h-full flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 bg-[#8E352E] text-[#FFFDF9] flex items-center justify-between shrink-0">
          <div>
            <h2 id="entry-modal-title" className="font-serif text-lg font-semibold text-[#FFFDF9]">
              {isAdjustmentMode ? 'Balance Adjustment & Settlement' : 'Log Expense / Ledger Entry'}
            </h2>
            <p className="text-xs text-[#F5ECE0]/85 mt-0.5">
              {isAdjustmentMode
                ? 'Post a clean + Taken or - Returned / Spent entry.'
                : '2-step speed entry · Syncs straight to ledgers & reports.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entry drawer"
            className="w-9 h-9 rounded-lg text-[#F5ECE0] hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6" noValidate>
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs text-[#9E2A2B] font-medium"
            >
              {error}
            </div>
          )}

          {/* STEP 1: Big Amount + 1-Tap Pill Selectors */}
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E352E]">
                Step 1 · Amount &amp; Selectors
              </span>
              {!isAdjustmentMode && (
                <button
                  type="button"
                  onClick={() => setShowAiPanel((v) => !v)}
                  className="text-xs font-semibold text-[#C45D28] hover:text-[#A84B1D] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{showAiPanel ? 'Hide AI Fill' : 'Smart AI Fill'}</span>
                </button>
              )}
            </div>

            {showAiPanel && !isAdjustmentMode && (
              <div className="p-3.5 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/60 space-y-2">
                <label htmlFor="entry-ai-note" className="block text-[11px] font-semibold text-[#2C1A15]">
                  Paste a note or WhatsApp message
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="entry-ai-note"
                    type="text"
                    value={aiNote}
                    onChange={(e) => setAiNote(e.target.value)}
                    placeholder="e.g. Amit paid 3200 cash to Solang Cab for Spiti pickup"
                    className="flex-1 h-9 px-3 rounded-lg border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
                  />
                  <button
                    type="button"
                    disabled={aiFilling}
                    onClick={handleAiQuickFill}
                    className="h-9 px-3 rounded-lg bg-[#8E352E] hover:bg-[#732923] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{aiFilling ? 'Filling...' : 'Auto Fill'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Hero INR Amount Input */}
            <div className="p-4 rounded-2xl bg-[#F5ECE0]/70 border border-[#E4D5C3]">
              <label htmlFor="entry-amount" className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E5649] mb-1">
                Amount (INR)
              </label>
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-3xl font-bold text-[#8E352E]">₹</span>
                <input
                  id="entry-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  autoFocus
                  className="w-full bg-transparent text-3xl font-bold font-mono tabular-nums text-[#2C1A15] placeholder:text-[#6E5649]/40 focus:outline-none"
                  required
                />
              </div>
            </div>

            {/* 1-Tap Pill Selector: Person */}
            <div>
              <span className="block text-xs font-semibold text-[#2C1A15] mb-2">
                Person / Account Holder
              </span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Account holder">
                {accounts.map((acc) => {
                  const active = accountId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setAccountId(acc.id)}
                      className={`h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer border inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-[#C45D28] text-[#FFFDF9] border-[#C45D28]'
                          : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                          active ? 'bg-[#FFFDF9]/20 text-[#FFFDF9]' : 'bg-[#8E352E]/10 text-[#8E352E]'
                        }`}
                      >
                        {acc.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span>{acc.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1-Tap Pill Selector: Source / Flow */}
            <div>
              <span className="block text-xs font-semibold text-[#2C1A15] mb-2">
                {isAdjustmentMode ? 'Settlement / Adjustment Direction' : 'Source & Ledger Flow'}
              </span>
              {isAdjustmentMode ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setType('taken')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      type === 'taken'
                        ? 'bg-[#8E352E] text-[#FFFDF9] border-[#8E352E]'
                        : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                    }`}
                  >
                    + Company Paid / Advance
                  </button>
                  <button
                    type="button"
                    onClick={() => setType('given')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      type === 'given'
                        ? 'bg-[#2E6F40] text-[#FFFDF9] border-[#2E6F40]'
                        : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                    }`}
                  >
                    − Returned / Own Pocket
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'given', label: 'Own Pocket / Spent', sub: 'Member spent for Co.' },
                      { id: 'taken', label: 'Company Advance', sub: 'Taken from Co. account' },
                      { id: 'expense', label: 'Direct Co. Expense', sub: 'Paid directly by Co.' },
                      { id: 'revenue', label: 'Company Revenue', sub: 'Client booking inflow' },
                    ] as const
                  ).map((item) => {
                    const active = type === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setType(item.id);
                          if (item.id === 'taken') {
                            setCategory('Company Float');
                            if (!payee) setPayee('Atlas Trails Company Account');
                          } else if (item.id === 'revenue') {
                            setCategory('Tour Packages Revenue');
                            if (payee === 'Atlas Trails Company Account') setPayee('');
                          } else {
                            if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
                              setCategory(EXPENSE_CATEGORIES[0]);
                            }
                            if (payee === 'Atlas Trails Company Account') setPayee('');
                          }
                        }}
                        className={`py-2.5 px-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#8E352E] text-[#FFFDF9] border-[#8E352E]'
                            : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]/70'
                        }`}
                      >
                        <span className="text-xs font-semibold block">{item.label}</span>
                        <span
                          className={`text-[10px] block mt-0.5 ${
                            active ? 'text-[#F5ECE0]/80' : 'text-[#6E5649]'
                          }`}
                        >
                          {item.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 1-Tap Pill Selector: Payment Mode */}
            <div>
              <span className="block text-xs font-semibold text-[#2C1A15] mb-2">
                Payment Mode
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PAYMENT_MODES.map((m) => {
                  const Icon = MODE_META[m];
                  const active = paymentMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMode(m)}
                      className={`h-10 px-2.5 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#C45D28] text-[#FFFDF9] border-[#C45D28]'
                          : 'bg-[#FFFDF9] text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{m}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* STEP 2: Payee, Quick Category Chips & Remarks */}
          <div className="pt-5 border-t border-[#E4D5C3] space-y-4">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-[#8E352E]">
              Step 2 · Where Spent &amp; Details
            </span>

            {(type === 'given' || type === 'expense') && (
              <div>
                <span className="block text-xs font-semibold text-[#2C1A15] mb-2">
                  Quick Category
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#8E352E] text-[#FFFDF9] border-[#8E352E]'
                            : 'bg-[#F5ECE0]/70 text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="entry-payee" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                Vendor / Payee / Where Spent
              </label>
              <input
                id="entry-payee"
                type="text"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                placeholder="e.g. Kaza Eco Lodge or HP Petrol Pump"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="entry-date" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                  Date
                </label>
                <input
                  id="entry-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
                  required
                />
              </div>

              <div>
                <label htmlFor="entry-category" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                  Ledger Category
                </label>
                {type === 'given' || type === 'expense' ? (
                  <select
                    id="entry-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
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
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
                    required
                  />
                )}
              </div>
            </div>

            <div>
              <label htmlFor="entry-remarks" className="block text-xs font-semibold text-[#2C1A15] mb-1.5">
                Remarks / Notes
              </label>
              <input
                id="entry-remarks"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Spiti Valley group booking or balance settlement"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] focus:outline-none focus:ring-2 focus:ring-[#C45D28]"
                required
              />
            </div>

            {!isAdjustmentMode && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowGstFields((v) => !v)}
                  className="text-xs font-semibold text-[#8E352E] hover:text-[#C45D28] inline-flex items-center gap-1 cursor-pointer"
                >
                  {showGstFields ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{showGstFields ? 'Hide GST & Invoice Details' : 'Add GST Tax & Invoice Details (Optional)'}</span>
                </button>

                {showGstFields && (
                  <div className="mt-3 p-3.5 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/50 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="entry-gst-rate" className="block text-[11px] font-semibold text-[#2C1A15] mb-1">
                        GST Rate
                      </label>
                      <select
                        id="entry-gst-rate"
                        value={gstRate}
                        onChange={(e) => setGstRate(Number(e.target.value) as GstRate)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
                      >
                        <option value={0}>0% (Non-GST)</option>
                        <option value={5}>5% GST</option>
                        <option value={12}>12% GST</option>
                        <option value={18}>18% GST</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="entry-gst-basis" className="block text-[11px] font-semibold text-[#2C1A15] mb-1">
                        Tax Basis
                      </label>
                      <select
                        id="entry-gst-basis"
                        value={isGstInclusive ? 'inclusive' : 'exclusive'}
                        onChange={(e) => setIsGstInclusive(e.target.value === 'inclusive')}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
                      >
                        <option value="inclusive">Amount Includes GST</option>
                        <option value="exclusive">Base Amount + Add GST</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="entry-inv" className="block text-[11px] font-semibold text-[#2C1A15] mb-1">
                        Invoice # (Optional)
                      </label>
                      <input
                        id="entry-inv"
                        type="text"
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        placeholder="e.g. INV-2026-104"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
                      />
                    </div>
                    <div>
                      <label htmlFor="entry-gstin" className="block text-[11px] font-semibold text-[#2C1A15] mb-1">
                        Party GSTIN (Optional)
                      </label>
                      <input
                        id="entry-gstin"
                        type="text"
                        value={partyGstin}
                        onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
                        placeholder="02ABCDE1234F1Z5"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#E4D5C3] bg-[#FFFDF9] font-mono text-xs text-[#2C1A15]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky Drawer Footer */}
          <div className="pt-4 border-t border-[#E4D5C3] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] cursor-pointer shadow-xs"
            >
              {submitting ? 'Saving...' : isAdjustmentMode ? 'Save Settlement' : 'Save Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
