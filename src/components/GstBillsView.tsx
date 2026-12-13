import React, { useMemo, useState } from 'react';
import { FileText, Plus, Trash2, Upload, Wallet } from 'lucide-react';
import { computeGstSummary } from '../lib/accountingEngine.ts';
import { formatINR } from '../lib/finance.ts';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type AccountHolder,
  type AuditLogEntry,
  type BillRecord,
  type GstRate,
  type LedgerTransaction,
  type PaymentMode,
} from '../lib/types.ts';

interface GstBillsViewProps {
  transactions: LedgerTransaction[];
  bills: BillRecord[];
  currentUser: AccountHolder;
  token: string;
  onBillCreated: (bill: BillRecord, auditLogs?: AuditLogEntry[]) => void;
  onBillPaid: (
    bill: BillRecord,
    transaction: LedgerTransaction,
    auditLogs?: AuditLogEntry[],
  ) => void;
  onBillDeleted: (billId: string, auditLogs?: AuditLogEntry[]) => void;
}

export function GstBillsView({
  transactions,
  bills,
  currentUser,
  token,
  onBillCreated,
  onBillPaid,
  onBillDeleted,
}: GstBillsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const gstSummary = useMemo(() => computeGstSummary(transactions), [transactions]);

  const [filterKind, setFilterKind] = useState<'ALL' | 'vendor_bill' | 'client_invoice' | 'unpaid'>('ALL');
  const [showAddBill, setShowAddBill] = useState(false);

  // New Bill / Invoice form state
  const today = new Date().toISOString().slice(0, 10);
  const [kind, setKind] = useState<'vendor_bill' | 'client_invoice'>('vendor_bill');
  const [date, setDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [partyName, setPartyName] = useState('');
  const [partyGstin, setPartyGstin] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[1]);
  const [amount, setAmount] = useState('');
  const [gstRate, setGstRate] = useState<GstRate>(5);
  const [isGstInclusive, setIsGstInclusive] = useState(true);
  const [notes, setNotes] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentDataUrl, setAttachmentDataUrl] = useState('');
  const [savingBill, setSavingBill] = useState(false);

  // Payment / Settlement modal state
  const [payingBill, setPayingBill] = useState<BillRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [payMode, setPayMode] = useState<PaymentMode>('UPI');
  const [payingSubmitting, setPayingSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (filterKind === 'vendor_bill' && b.kind !== 'vendor_bill') return false;
      if (filterKind === 'client_invoice' && b.kind !== 'client_invoice') return false;
      if (filterKind === 'unpaid' && b.status === 'Paid') return false;
      return true;
    });
  }, [bills, filterKind]);

  const pendingPayables = useMemo(
    () =>
      bills
        .filter((b) => b.kind === 'vendor_bill' && b.status !== 'Paid')
        .reduce((s, b) => s + Math.max(0, b.totalAmount - b.paidAmount), 0),
    [bills],
  );

  const pendingReceivables = useMemo(
    () =>
      bills
        .filter((b) => b.kind === 'client_invoice' && b.status !== 'Paid')
        .reduce((s, b) => s + Math.max(0, b.totalAmount - b.paidAmount), 0),
    [bills],
  );

  function handleAttachmentChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024) {
      setError('Attachment file size must be under 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachmentName(file.name);
        setAttachmentDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const num = Number(amount);
    if (!partyName.trim() || !invoiceNumber.trim() || !Number.isFinite(num) || num <= 0) {
      setError('Party name, invoice number, and amount greater than ₹0 are required.');
      return;
    }

    setSavingBill(true);
    try {
      const res = await fetch('/api/bills', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          kind,
          date,
          dueDate,
          partyName: partyName.trim(),
          partyGstin: partyGstin.trim(),
          invoiceNumber: invoiceNumber.trim(),
          category,
          amount: num,
          gstRate,
          isGstInclusive,
          notes: notes.trim(),
          attachmentName,
          attachmentDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to save bill/invoice.');
        return;
      }
      onBillCreated(data.bill, data.auditLogs);
      setPartyName('');
      setPartyGstin('');
      setInvoiceNumber('');
      setAmount('');
      setNotes('');
      setAttachmentName('');
      setAttachmentDataUrl('');
      setShowAddBill(false);
    } catch {
      setError('Network error while creating bill.');
    } finally {
      setSavingBill(false);
    }
  }

  async function handlePayBill(e: React.FormEvent) {
    e.preventDefault();
    if (!payingBill) return;
    setError(null);
    const num = Number(payAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid settlement amount greater than ₹0.');
      return;
    }

    setPayingSubmitting(true);
    try {
      const res = await fetch(`/api/bills/${payingBill.id}/pay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          amount: num,
          date: payDate,
          paymentMode: payMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not post settlement voucher.');
        return;
      }
      onBillPaid(data.bill, data.transaction, data.auditLogs);
      setPayingBill(null);
    } catch {
      setError('Network error while settling bill.');
    } finally {
      setPayingSubmitting(false);
    }
  }

  async function handleDeleteBill(id: string) {
    setError(null);
    try {
      const res = await fetch(`/api/bills/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not remove bill.');
        return;
      }
      onBillDeleted(id, data.auditLogs);
    } catch {
      setError('Network error while removing bill.');
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* GST Summary Strip */}
      <section aria-label="GST and TDS Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 block">Output GST Liability</span>
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 block">
            {formatINR(gstSummary.outputTaxTotal)}
          </span>
          <span className="text-[11px] text-slate-500 block">
            CGST {formatINR(gstSummary.outputCgst)} · SGST {formatINR(gstSummary.outputSgst)} · IGST{' '}
            {formatINR(gstSummary.outputIgst)}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 block">Input Tax Credit (ITC)</span>
          <span className="font-mono tabular-nums text-2xl font-bold text-emerald-700 block">
            {formatINR(gstSummary.inputItcTotal)}
          </span>
          <span className="text-[11px] text-slate-500 block">
            CGST {formatINR(gstSummary.inputCgst)} · SGST {formatINR(gstSummary.inputSgst)} · IGST{' '}
            {formatINR(gstSummary.inputIgst)}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 block">Net GST Payable / (Credit)</span>
          <span
            className={`font-mono tabular-nums text-2xl font-bold block ${
              gstSummary.netGstPayable > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatINR(gstSummary.netGstPayable)}
          </span>
          <span className="text-[11px] text-slate-500 block">
            {gstSummary.netGstPayable > 0
              ? 'Net GST liability to remit'
              : 'Available ITC credit carry-forward'}
            {gstSummary.tdsTotal > 0 ? ` · TDS: ${formatINR(gstSummary.tdsTotal)}` : ''}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <span className="text-xs font-semibold text-slate-500 block">Open Bills &amp; Invoices</span>
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <div>
              <span className="text-[11px] text-slate-500 block">Vendor Payable</span>
              <span className="font-mono tabular-nums text-base font-bold text-red-700">
                {formatINR(pendingPayables)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Client Due</span>
              <span className="font-mono tabular-nums text-base font-bold text-emerald-700">
                {formatINR(pendingReceivables)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Add Bill / Invoice Form */}
      {isAdmin && showAddBill && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <form onSubmit={handleCreateBill} className="space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-slate-900">
                Log Pending Vendor Bill or Client Invoice
              </h3>
              <button
                type="button"
                onClick={() => setShowAddBill(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="bill-kind" className="block text-xs font-semibold text-slate-700 mb-1">
                  Document Type
                </label>
                <select
                  id="bill-kind"
                  value={kind}
                  onChange={(e) => {
                    const nextKind = e.target.value as 'vendor_bill' | 'client_invoice';
                    setKind(nextKind);
                    setCategory(nextKind === 'client_invoice' ? 'Tour Packages Revenue' : EXPENSE_CATEGORIES[1]);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="vendor_bill">Vendor Bill (Payable)</option>
                  <option value="client_invoice">Client Invoice (Receivable)</option>
                </select>
              </div>
              <div>
                <label htmlFor="bill-date" className="block text-xs font-semibold text-slate-700 mb-1">
                  Bill Date
                </label>
                <input
                  id="bill-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-due" className="block text-xs font-semibold text-slate-700 mb-1">
                  Due Date
                </label>
                <input
                  id="bill-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="bill-party" className="block text-xs font-semibold text-slate-700 mb-1">
                  Party / Vendor / Client Name
                </label>
                <input
                  id="bill-party"
                  type="text"
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="e.g. Kaza Eco Lodge"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-inv" className="block text-xs font-semibold text-slate-700 mb-1">
                  Invoice Number
                </label>
                <input
                  id="bill-inv"
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="e.g. INV-2026-089"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-gstin" className="block text-xs font-semibold text-slate-700 mb-1">
                  Party GSTIN (Optional)
                </label>
                <input
                  id="bill-gstin"
                  type="text"
                  value={partyGstin}
                  onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
                  placeholder="e.g. 02ABCDE1234F1Z5"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="bill-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount (₹ INR)
                </label>
                <input
                  id="bill-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="25000"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-xs text-slate-900"
                  required
                />
              </div>
              <div>
                <label htmlFor="bill-gst-rate" className="block text-xs font-semibold text-slate-700 mb-1">
                  GST Rate
                </label>
                <select
                  id="bill-gst-rate"
                  value={gstRate}
                  onChange={(e) => setGstRate(Number(e.target.value) as GstRate)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value={0}>0% (Exempt / Non-GST)</option>
                  <option value={5}>5% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
              <div>
                <label htmlFor="bill-gst-basis" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tax Calculation
                </label>
                <select
                  id="bill-gst-basis"
                  value={isGstInclusive ? 'inclusive' : 'exclusive'}
                  onChange={(e) => setIsGstInclusive(e.target.value === 'inclusive')}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="inclusive">Total Includes GST</option>
                  <option value="exclusive">Base + Add GST</option>
                </select>
              </div>
              <div>
                <label htmlFor="bill-category" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ledger Head
                </label>
                <input
                  id="bill-category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label htmlFor="bill-notes" className="block text-xs font-semibold text-slate-700 mb-1">
                  Notes (Optional)
                </label>
                <input
                  id="bill-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Room block or trip package reference"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="h-9 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer truncate">
                  <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{attachmentName || 'Attach Bill PDF/Image'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleAttachmentChange}
                    className="sr-only"
                  />
                </label>
                <button
                  type="submit"
                  disabled={savingBill}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  {savingBill ? 'Saving...' : 'Save Document'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Pending Bills & Client Invoices Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Vendor Bills &amp; Client Invoices ({filteredBills.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Recording a payment automatically posts a balanced Payment or Receipt Voucher with GST split.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter bills and invoices"
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value as typeof filterKind)}
              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="ALL">All Documents ({bills.length})</option>
              <option value="vendor_bill">Vendor Bills</option>
              <option value="client_invoice">Client Invoices</option>
              <option value="unpaid">Unpaid / Partially Paid</option>
            </select>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAddBill((prev) => !prev)}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Bill / Invoice</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4">Date / Due</th>
                <th className="py-3 px-4">Type &amp; Invoice #</th>
                <th className="py-3 px-4">Party &amp; GSTIN</th>
                <th className="py-3 px-4 text-right">Base + GST</th>
                <th className="py-3 px-4 text-right">Total / Paid</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    No bills or client invoices logged yet.
                  </td>
                </tr>
              ) : (
                filteredBills.map((b) => {
                  const balanceDue = Math.max(0, Math.round((b.totalAmount - b.paidAmount) * 100) / 100);
                  const statusColor =
                    b.status === 'Paid'
                      ? 'text-emerald-700'
                      : b.status === 'Overdue'
                        ? 'text-red-700'
                        : 'text-amber-700';

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        <span className="block text-slate-900">{b.date}</span>
                        <span className="text-[11px] text-slate-400">Due {b.dueDate}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-slate-900 block">
                          {b.kind === 'client_invoice' ? 'Client Invoice' : 'Vendor Bill'} · {b.invoiceNumber}
                        </span>
                        <span className="text-[11px] text-slate-500">{b.category}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-medium text-slate-900 block">{b.partyName}</span>
                        {b.partyGstin && (
                          <span className="font-mono text-[11px] text-slate-500">GSTIN: {b.partyGstin}</span>
                        )}
                        {b.attachmentDataUrl && (
                          <a
                            href={b.attachmentDataUrl}
                            download={b.attachmentName || `${b.invoiceNumber}.pdf`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline mt-0.5"
                          >
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>{b.attachmentName || 'View Attachment'}</span>
                          </a>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        <span className="block">{formatINR(b.baseAmount)}</span>
                        <span className="text-[11px] text-slate-500">
                          {b.gstRate > 0 ? `+ ${b.gstRate}% GST (${formatINR(b.gstAmount)})` : '0% GST'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className="font-bold text-slate-900 block">{formatINR(b.totalAmount)}</span>
                        <span className="text-[11px] text-slate-500">
                          Settled: {formatINR(b.paidAmount)}
                        </span>
                      </td>
                      <td className={`py-3 px-4 font-bold whitespace-nowrap ${statusColor}`}>
                        {b.status}
                        {balanceDue > 0 && (
                          <span className="block font-mono text-[11px] font-normal text-slate-500">
                            Due {formatINR(balanceDue)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {isAdmin && balanceDue > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingBill(b);
                              setPayAmount(String(balanceDue));
                              setPayDate(today);
                              setPayMode('UPI');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3 h-3" aria-hidden="true" />
                            <span>{b.kind === 'client_invoice' ? 'Record Receipt' : 'Pay Bill'}</span>
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBill(b.id)}
                            aria-label={`Delete ${b.invoiceNumber}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Settlement Modal */}
      {payingBill && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bill-pay-modal-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 id="bill-pay-modal-title" className="font-display text-base font-bold text-slate-900">
                {payingBill.kind === 'client_invoice' ? 'Record Client Receipt' : 'Pay Vendor Bill'} · {payingBill.invoiceNumber}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {payingBill.partyName} · Remaining {formatINR(payingBill.totalAmount - payingBill.paidAmount)}
              </p>
            </div>
            <form onSubmit={handlePayBill} className="p-6 space-y-4">
              <div>
                <label htmlFor="pay-bill-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                  Settlement Amount (₹ INR)
                </label>
                <input
                  id="pay-bill-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pay-bill-date" className="block text-xs font-semibold text-slate-700 mb-1">
                    Date
                  </label>
                  <input
                    id="pay-bill-date"
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="pay-bill-mode" className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Mode
                  </label>
                  <select
                    id="pay-bill-mode"
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPayingBill(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payingSubmitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {payingSubmitting ? 'Posting Voucher...' : 'Post Payment Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
