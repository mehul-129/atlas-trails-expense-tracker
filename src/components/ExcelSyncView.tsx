import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Sparkles, Upload } from 'lucide-react';
import type { AiAction, AtlasStoreSnapshot } from '../lib/aiActions.ts';
import {
  downloadSampleExcelTemplate,
  exportAllDataToExcel,
  readSpreadsheetHeadersAndRows,
} from '../lib/excel.ts';
import {
  formatINR,
  guessColumnMapping,
  mapAndValidateExcelRows,
} from '../lib/finance.ts';
import type {
  AccountHolder,
  AccountLedgerSummary,
  ExcelColumnMapping,
  ExcelTargetField,
  LedgerEntryType,
  LedgerTransaction,
  PaymentMode,
  SalaryRecord,
} from '../lib/types.ts';

interface AiExcelPreview {
  sheetSummary: string;
  newAccounts: Array<{ name: string; designation: string; role: 'admin' | 'member' }>;
  rows: Array<{
    rowNumber: number;
    date: string;
    accountName: string;
    type: LedgerEntryType;
    paymentMode: PaymentMode;
    payee: string;
    category: string;
    amount: number;
    description: string;
    isAdjustment: boolean;
  }>;
  skippedRows: Array<{ rowNumber: number; reason: string }>;
}

interface ExcelSyncViewProps {
  accounts: AccountHolder[];
  currentUser: AccountHolder;
  transactions: LedgerTransaction[];
  accountSummaries: AccountLedgerSummary[];
  salaries: SalaryRecord[];
  token: string;
  onImported: (imported: LedgerTransaction[]) => void;
  onStoreUpdated: (nextStore: AtlasStoreSnapshot) => void;
}

const MAPPING_FIELDS: { key: ExcelTargetField; label: string; hint: string }[] = [
  { key: 'date', label: 'Date', hint: 'YYYY-MM-DD or DD/MM/YYYY' },
  { key: 'person', label: 'Person [Account Name]', hint: 'Any Company Account Holder' },
  { key: 'type', label: 'Transaction Type', hint: 'Taken / Given / Expense / Revenue' },
  { key: 'paymentMode', label: 'Payment Mode', hint: 'UPI / NetBanking / Cash' },
  { key: 'payee', label: 'Payee / Where Spent', hint: 'Vendor, Hotel, Client, etc.' },
  { key: 'category', label: 'Category', hint: 'Travel, Stay, Booking, etc.' },
  { key: 'amount', label: 'Amount (₹)', hint: 'Positive INR amount' },
  { key: 'remarks', label: 'Remarks / Notes', hint: 'Optional details' },
];

export function ExcelSyncView({
  accounts,
  currentUser,
  transactions,
  accountSummaries,
  salaries,
  token,
  onImported,
  onStoreUpdated,
}: ExcelSyncViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<ExcelColumnMapping>({
    date: '',
    person: '',
    type: '',
    paymentMode: '',
    payee: '',
    category: '',
    amount: '',
    remarks: '',
  });
  const [importing, setImporting] = useState(false);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiApplying, setAiApplying] = useState(false);
  const [aiPreview, setAiPreview] = useState<AiExcelPreview | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const mappedPreview = useMemo(() => {
    if (rawRows.length === 0) return [];
    return mapAndValidateExcelRows(rawRows, mapping, accounts);
  }, [rawRows, mapping, accounts]);

  const validRows = useMemo(
    () => mappedPreview.filter((r) => r.isValid && r.normalized),
    [mappedPreview],
  );
  const invalidRows = useMemo(
    () => mappedPreview.filter((r) => !r.isValid),
    [mappedPreview],
  );

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setStatusMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const parsed = await readSpreadsheetHeadersAndRows(file);
      if (parsed.rows.length === 0 || parsed.headers.length === 0) {
        setStatusMessage({
          type: 'err',
          text: 'The selected spreadsheet contains no readable header columns or data rows.',
        });
        return;
      }
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(guessColumnMapping(parsed.headers));
      setAiPreview(null);
    } catch {
      setStatusMessage({
        type: 'err',
        text: 'Could not read this file. Upload a valid .xlsx, .xls, or .csv sheet.',
      });
    } finally {
      e.target.value = '';
    }
  }

  async function handleSmartAiExcel(autoApply: boolean) {
    if (rawRows.length === 0) return;
    setStatusMessage(null);
    setAiAnalyzing(true);
    try {
      const res = await fetch('/api/ai/excel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          fileName,
          headers,
          rows: rawRows,
          autoApply,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage({ type: 'err', text: data.error ?? 'Smart AI could not analyze this file.' });
        return;
      }

      if (data.autoApplied && data.store) {
        onStoreUpdated(data.store);
        setFileName('');
        setHeaders([]);
        setRawRows([]);
        setAiPreview(null);
        setStatusMessage({
          type: 'ok',
          text: `${data.sheetSummary} Applied ${Array.isArray(data.applied) ? data.applied.length : data.rows?.length ?? 0} updates automatically.`,
        });
        return;
      }

      setAiPreview({
        sheetSummary: data.sheetSummary ?? `Analyzed ${rawRows.length} rows.`,
        newAccounts: Array.isArray(data.newAccounts) ? data.newAccounts : [],
        rows: Array.isArray(data.rows) ? data.rows : [],
        skippedRows: Array.isArray(data.skippedRows) ? data.skippedRows : [],
      });
      setStatusMessage({
        type: 'ok',
        text: `Smart AI understood "${fileName}". Review the interpreted rows below or apply them all.`,
      });
    } catch {
      setStatusMessage({ type: 'err', text: 'Network error while analyzing file with Smart AI.' });
    } finally {
      setAiAnalyzing(false);
    }
  }

  async function handleApplyAiPreview() {
    if (!aiPreview) return;
    setStatusMessage(null);
    setAiApplying(true);
    try {
      const actions: AiAction[] = [
        ...aiPreview.newAccounts.map((acc) => ({
          kind: 'create_account' as const,
          name: acc.name,
          designation: acc.designation,
          role: acc.role,
          initialSalary: 0,
        })),
        ...aiPreview.rows.map((row) => ({
          kind: 'create_transaction' as const,
          date: row.date,
          accountName: row.accountName,
          type: row.type,
          category: row.category,
          payee: row.payee,
          amount: row.amount,
          paymentMode: row.paymentMode,
          description: row.description,
          isAdjustment: row.isAdjustment,
        })),
      ];

      const res = await fetch('/api/ai/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ actions }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage({ type: 'err', text: data.error ?? 'Could not apply Smart AI changes.' });
        return;
      }
      if (data.store) {
        onStoreUpdated(data.store);
      }
      const appliedCount = Array.isArray(data.applied) ? data.applied.length : actions.length;
      setFileName('');
      setHeaders([]);
      setRawRows([]);
      setAiPreview(null);
      setStatusMessage({
        type: 'ok',
        text: `Smart AI applied ${appliedCount} accounting updates across accounts, ledgers, charts, and payment modes.`,
      });
    } catch {
      setStatusMessage({ type: 'err', text: 'Network error while applying Smart AI sheet updates.' });
    } finally {
      setAiApplying(false);
    }
  }

  async function handleConfirmAutoDistribute() {
    setStatusMessage(null);
    if (validRows.length === 0) {
      setStatusMessage({
        type: 'err',
        text: 'No valid rows are ready to import. Adjust your column mapping above.',
      });
      return;
    }

    setImporting(true);
    try {
      const payload = validRows.map((r) => ({
        date: r.normalized!.date,
        accountId: r.normalized!.accountId,
        type: r.normalized!.type,
        paymentMode: r.normalized!.paymentMode,
        payee: r.normalized!.payee,
        category: r.normalized!.category,
        amount: r.normalized!.amount,
        description: r.normalized!.description,
      }));

      const res = await fetch('/api/transactions/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ transactions: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage({ type: 'err', text: data.error ?? 'Import failed.' });
        return;
      }

      onImported(data.transactions);
      setFileName('');
      setHeaders([]);
      setRawRows([]);
      setStatusMessage({
        type: 'ok',
        text: `Auto-distributed ${data.importedCount} Excel row${data.importedCount === 1 ? '' : 's'} into company accounts, Profit/Cost charts, and Payment Modes breakdown.`,
      });
    } catch {
      setStatusMessage({
        type: 'err',
        text: 'Network error while importing spreadsheet rows.',
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Action Cards: Upload, Sample Template, Full Export */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Upload Excel / CSV &amp; Smart Column Mapping
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload any .xlsx, .xls, or .csv sheet. Map your columns below and confirm to auto-update company accounts, charts, and Payment Modes.
              </p>
            </div>
            <FileSpreadsheet className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden="true" />
          </div>

          {isAdmin && (
            <input
              ref={fileInputRef}
              id="excel-upload-input"
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="sr-only"
            />
          )}

          <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/60 space-y-3">
            <p className="text-xs text-slate-600">
              {!isAdmin
                ? 'View-only mode: Only Admins can upload and import spreadsheets.'
                : fileName
                  ? `Loaded "${fileName}" (${rawRows.length} rows detected)`
                  : 'Choose an Excel or CSV file from your computer to map columns and preview rows.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{fileName ? 'Select Another File' : 'Select Excel / CSV File'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => downloadSampleExcelTemplate()}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download Sample Excel Template</span>
              </button>

              {isAdmin && rawRows.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() => handleSmartAiExcel(false)}
                    className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{aiAnalyzing ? 'Smart AI Reading...' : 'Smart AI Analyze Sheet'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiAnalyzing}
                    onClick={() => handleSmartAiExcel(true)}
                    className="h-9 px-4 rounded-lg border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-xs font-semibold text-emerald-800 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{aiAnalyzing ? 'Working...' : 'AI Understand & Apply Automatically'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {statusMessage && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                statusMessage.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {statusMessage.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h3 className="font-display text-base font-bold text-slate-900">
              Export All Accounting Data
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Download a multi-sheet Excel workbook containing all transactions, company account receivables &amp; payables summaries, locked salaries, and revision history.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportAllDataToExcel(transactions, accountSummaries, salaries)}
            className="w-full h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export All Data to Excel</span>
          </button>
        </div>
      </section>

      {/* Smart AI Sheet Interpretation Preview */}
      {aiPreview && (
        <section
          aria-label="Smart AI Excel interpretation preview"
          className="bg-white border border-emerald-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>Smart AI Interpretation · {fileName}</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">{aiPreview.sheetSummary}</p>
            </div>

            <button
              type="button"
              disabled={aiApplying || (aiPreview.rows.length === 0 && aiPreview.newAccounts.length === 0)}
              onClick={handleApplyAiPreview}
              className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {aiApplying
                  ? 'Applying AI Updates...'
                  : `Apply AI Changes (${aiPreview.rows.length} entries${aiPreview.newAccounts.length > 0 ? ` + ${aiPreview.newAccounts.length} accounts` : ''})`}
              </span>
            </button>
          </div>

          {aiPreview.newAccounts.length > 0 && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <strong>New company accounts detected:</strong>{' '}
              {aiPreview.newAccounts.map((a) => `${a.name} (${a.designation})`).join(', ')} — will be created automatically on apply.
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-3">Row</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Account</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 px-3">Payee &amp; Category</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {aiPreview.rows.map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">#{r.rowNumber}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">{r.date}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">{r.accountName}</td>
                    <td className="py-2.5 px-3 text-slate-700 uppercase">{r.type}</td>
                    <td className="py-2.5 px-3 text-slate-700">{r.paymentMode}</td>
                    <td className="py-2.5 px-3 text-slate-700">
                      <span className="font-medium text-slate-900">{r.payee}</span> · {r.category}
                      <span className="block text-[11px] text-slate-500">{r.description}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatINR(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {aiPreview.skippedRows.length > 0 && (
            <p className="text-xs text-slate-500">
              Skipped {aiPreview.skippedRows.length} summary/blank row(s):{' '}
              {aiPreview.skippedRows.map((s) => `#${s.rowNumber} (${s.reason})`).join('; ')}
            </p>
          )}
        </section>
      )}

      {/* Smart Column Mapping & Validation Preview */}
      {rawRows.length > 0 && !aiPreview && (
        <section
          aria-label="Smart column mapping and row preview"
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Smart Column Mapping · {fileName}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {validRows.length} valid row{validRows.length === 1 ? '' : 's'} ready ·{' '}
                {invalidRows.length} flagged row{invalidRows.length === 1 ? '' : 's'}
              </p>
            </div>

            <button
              type="button"
              disabled={importing || validRows.length === 0}
              onClick={handleConfirmAutoDistribute}
              className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {importing
                  ? 'Distributing Rows...'
                  : `Confirm & Auto-Distribute (${validRows.length})`}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            {MAPPING_FIELDS.map((field) => (
              <div key={field.key}>
                <label
                  htmlFor={`map-${field.key}`}
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  {field.label}
                </label>
                <select
                  id={`map-${field.key}`}
                  value={mapping[field.key]}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="">-- Not Mapped --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-500 block mt-0.5">{field.hint}</span>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-3">Row</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Person</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 px-3">Payee / Where Spent</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {mappedPreview.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={row.isValid ? 'bg-white' : 'bg-red-50/60'}
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                      #{row.rowNumber}
                    </td>
                    <td className="py-2.5 px-3">
                      {row.isValid ? (
                        <span className="text-emerald-700 font-semibold">Valid</span>
                      ) : (
                        <span className="text-red-700 font-medium">{row.errors.join(' · ')}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                      {row.normalized?.date ?? (row.rawDate || '—')}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {row.normalized?.accountName ?? (row.rawPerson || '—')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {row.normalized?.type ?? (row.rawType || '—')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {row.normalized?.paymentMode ?? (row.rawPaymentMode || '—')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {row.normalized?.payee ?? (row.rawPayee || '—')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {row.normalized ? formatINR(row.normalized.amount) : row.rawAmount || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
