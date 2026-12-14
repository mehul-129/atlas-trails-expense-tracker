import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  computeBalanceSheet,
  computeCashAndBankBook,
  computeProfitAndLoss,
  computeTrialBalance,
  deriveVoucherLines,
  getFinancialYearRange,
  inferVoucherType,
} from '../lib/accountingEngine.ts';
import { exportAllDataToExcel, exportReportWorkbook } from '../lib/excel.ts';
import { formatINR } from '../lib/finance.ts';
import type {
  AccountHolder,
  AccountLedgerSummary,
  AuditLogEntry,
  BillRecord,
  FinancialYearId,
  LedgerTransaction,
  SalaryRecord,
} from '../lib/types.ts';

type ReportSubTab = 'pnl' | 'balance_sheet' | 'trial_balance' | 'books';
type BookSubTab = 'day_book' | 'bank_book' | 'cash_book';

interface FinancialReportsViewProps {
  accounts: AccountHolder[];
  openingBalance: number;
  transactions: LedgerTransaction[];
  salaries: SalaryRecord[];
  bills: BillRecord[];
  auditLogs: AuditLogEntry[];
  accountSummaries: AccountLedgerSummary[];
  selectedFy: FinancialYearId;
  onChangeFy: (fy: FinancialYearId) => void;
}

export function FinancialReportsView({
  accounts,
  openingBalance,
  transactions,
  salaries,
  bills,
  auditLogs,
  accountSummaries,
  selectedFy,
  onChangeFy,
}: FinancialReportsViewProps) {
  const [subTab, setSubTab] = useState<ReportSubTab>('pnl');
  const [bookTab, setBookTab] = useState<BookSubTab>('day_book');

  const fyRange = useMemo(() => getFinancialYearRange(selectedFy), [selectedFy]);
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');

  const effectiveFrom = customFrom || fyRange.start;
  const effectiveTo = customTo || fyRange.end;

  const pnl = useMemo(
    () => computeProfitAndLoss(accounts, transactions, effectiveFrom, effectiveTo),
    [accounts, transactions, effectiveFrom, effectiveTo],
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(accounts, openingBalance, transactions, effectiveTo),
    [accounts, openingBalance, transactions, effectiveTo],
  );

  const trialBalance = useMemo(
    () => computeTrialBalance(accounts, openingBalance, transactions, effectiveFrom, effectiveTo),
    [accounts, openingBalance, transactions, effectiveFrom, effectiveTo],
  );

  const bankBook = useMemo(
    () => computeCashAndBankBook('bank', accounts, openingBalance, transactions, effectiveFrom, effectiveTo),
    [accounts, openingBalance, transactions, effectiveFrom, effectiveTo],
  );

  const cashBook = useMemo(
    () => computeCashAndBankBook('cash', accounts, openingBalance, transactions, effectiveFrom, effectiveTo),
    [accounts, openingBalance, transactions, effectiveFrom, effectiveTo],
  );

  const dayBookRows = useMemo(() => {
    return transactions
      .filter((tx) => {
        if (effectiveFrom && tx.date < effectiveFrom) return false;
        if (effectiveTo && tx.date > effectiveTo) return false;
        return true;
      })
      .sort((a, b) =>
        a.date !== b.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt),
      );
  }, [transactions, effectiveFrom, effectiveTo]);

  function handleExportActiveReport() {
    const mapKind =
      subTab === 'pnl'
        ? 'pnl'
        : subTab === 'balance_sheet'
          ? 'balance_sheet'
          : subTab === 'trial_balance'
            ? 'trial_balance'
            : 'day_book';

    exportReportWorkbook(mapKind, {
      accounts,
      openingBalance,
      transactions,
      accountSummaries,
      dateFrom: effectiveFrom,
      dateTo: effectiveTo,
    });
  }

  return (
    <div className="space-y-6">
      {/* Controls & CA Export Toolbar */}
      <section className="no-print bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="report-fy-select" className="block text-[11px] font-semibold text-[#6E5649] mb-1">
              Financial Year
            </label>
            <select
              id="report-fy-select"
              value={selectedFy}
              onChange={(e) => {
                onChangeFy(e.target.value as FinancialYearId);
                setCustomFrom('');
                setCustomTo('');
              }}
              className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs font-semibold text-[#2C1A15]"
            >
              <option value="FY2026-27">FY 2026-27</option>
              <option value="FY2025-26">FY 2025-26</option>
              <option value="ALL">All Periods</option>
            </select>
          </div>

          <div>
            <label htmlFor="report-date-from" className="block text-[11px] font-semibold text-[#6E5649] mb-1">
              From Date
            </label>
            <input
              id="report-date-from"
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
            />
          </div>

          <div>
            <label htmlFor="report-date-to" className="block text-[11px] font-semibold text-[#6E5649] mb-1">
              To Date
            </label>
            <input
              id="report-date-to"
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-9 px-2.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] text-xs text-[#2C1A15]"
            />
          </div>

          {(customFrom || customTo) && (
            <button
              type="button"
              onClick={() => {
                setCustomFrom('');
                setCustomTo('');
              }}
              className="mt-5 h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/70 hover:bg-[#F5ECE0] text-xs font-medium text-[#2C1A15] cursor-pointer"
            >
              Clear Dates
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportActiveReport}
            className="h-9 px-3.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#8E352E]" aria-hidden="true" />
            <span>Export Current Report (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportAllDataToExcel(
                transactions,
                accountSummaries,
                salaries,
                accounts,
                openingBalance,
                bills,
                auditLogs,
              )
            }
            className="h-9 px-3.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Full CA Financial Pack</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-3.5 rounded-xl bg-[#8E352E] hover:bg-[#742A24] text-xs font-semibold text-[#FFFDF9] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print CA PDF</span>
          </button>
        </div>
      </section>

      {/* Report Sub-Navigation */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Financial statement selector"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#FFFDF9] border border-[#E4D5C3] shadow-atlas"
        >
          {(
            [
              { id: 'pnl', label: 'Profit & Loss (P&L)' },
              { id: 'balance_sheet', label: 'Balance Sheet' },
              { id: 'trial_balance', label: 'Trial Balance' },
              { id: 'books', label: 'Day Book, Cash & Bank Book' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                subTab === t.id
                  ? 'bg-[#8E352E] text-[#FFFDF9]'
                  : 'text-[#6E5649] hover:text-[#2C1A15]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            exportReportWorkbook('member_ledgers', {
              accounts,
              openingBalance,
              transactions,
              accountSummaries,
            })
          }
          className="text-xs font-semibold text-[#C45D28] hover:text-[#A84B1D] cursor-pointer"
        >
          Download Member Ledgers (.xlsx)
        </button>
      </div>

      {/* Print Header */}
      <div className="hidden print:block border-b border-[#E4D5C3] pb-3 mb-4">
        <h2 className="font-serif text-xl font-bold text-[#8E352E]">
          Atlas Trails · Chartered Accountant Financial Statement
        </h2>
        <p className="text-xs text-[#6E5649]">
          Period: {effectiveFrom ?? 'Inception'} to {effectiveTo ?? 'Present'} ({fyRange.label})
        </p>
      </div>

      {/* 1. PROFIT & LOSS STATEMENT */}
      {subTab === 'pnl' && (
        <section
          aria-label="Profit and Loss Statement"
          className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden"
        >
          <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
                Statement of Profit &amp; Loss
              </h2>
              <p className="text-xs text-[#6E5649] mt-0.5">
                {effectiveFrom || effectiveTo
                  ? `Showing vouchers from ${effectiveFrom ?? 'start'} to ${effectiveTo ?? 'latest'}`
                  : fyRange.label}
              </p>
            </div>
            <div className="flex items-center gap-6 text-right">
              <div>
                <span className="text-[11px] text-[#6E5649] block">Gross Profit</span>
                <span className="font-mono tabular-nums text-base font-bold text-[#2C1A15]">
                  {formatINR(pnl.grossProfit)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#6E5649] block">Net Profit / (Loss)</span>
                <span
                  className={`font-mono tabular-nums text-lg font-bold ${
                    pnl.netProfit >= 0 ? 'text-[#2E6F40]' : 'text-[#9E2A2B]'
                  }`}
                >
                  {formatINR(pnl.netProfit)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E4D5C3]">
            {/* Expenses / Debit Side */}
            <div className="p-5 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#8E352E]">
                Expenses &amp; Direct Costs (Dr)
              </h3>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#2C1A15]">Direct Costs (Trips &amp; Vendors)</p>
                {pnl.directCosts.length === 0 ? (
                  <p className="text-xs text-[#6E5649]">No direct trip costs recorded in period.</p>
                ) : (
                  pnl.directCosts.map((c) => (
                    <div key={c.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                      <span className="text-[#6E5649]">{c.name}</span>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(c.amount)}
                      </span>
                    </div>
                  ))
                )}
                <div className="flex items-center justify-between text-xs font-bold pt-1">
                  <span className="text-[#2C1A15]">Total Direct Costs</span>
                  <span className="font-mono tabular-nums text-[#2C1A15]">{formatINR(pnl.totalDirectCosts)}</span>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-[#E4D5C3]">
                <p className="text-xs font-semibold text-[#2C1A15]">Indirect Expenses (Admin, Marketing &amp; Payroll)</p>
                {pnl.indirectExpenses.length === 0 ? (
                  <p className="text-xs text-[#6E5649]">No indirect expenses recorded in period.</p>
                ) : (
                  pnl.indirectExpenses.map((e) => (
                    <div key={e.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                      <span className="text-[#6E5649]">{e.name}</span>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(e.amount)}
                      </span>
                    </div>
                  ))
                )}
                <div className="flex items-center justify-between text-xs font-bold pt-1">
                  <span className="text-[#2C1A15]">Total Indirect Expenses</span>
                  <span className="font-mono tabular-nums text-[#2C1A15]">{formatINR(pnl.totalIndirectExpenses)}</span>
                </div>
              </div>
            </div>

            {/* Income / Credit Side */}
            <div className="p-5 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#8E352E]">
                Revenue &amp; Income (Cr)
              </h3>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#2C1A15]">Direct Income</p>
                {pnl.directIncome.length === 0 ? (
                  <p className="text-xs text-[#6E5649]">No tour or booking revenue recorded in period.</p>
                ) : (
                  pnl.directIncome.map((i) => (
                    <div key={i.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                      <span className="text-[#6E5649]">{i.name}</span>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(i.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {pnl.indirectIncome.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-[#E4D5C3]">
                  <p className="text-xs font-semibold text-[#2C1A15]">Indirect / Other Operating Income</p>
                  {pnl.indirectIncome.map((i) => (
                    <div key={i.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                      <span className="text-[#6E5649]">{i.name}</span>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(i.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-4 border-t border-[#E4D5C3] space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[#2C1A15]">Total Revenue (Excl. Output GST)</span>
                  <span className="font-mono tabular-nums text-[#2C1A15]">{formatINR(pnl.totalIncome)}</span>
                </div>
                <div className="flex items-center justify-between text-sm font-bold pt-2 border-t border-[#E4D5C3]/60">
                  <span className="text-[#2C1A15]">Net Profit / (Loss)</span>
                  <span
                    className={`font-mono tabular-nums ${
                      pnl.netProfit >= 0 ? 'text-[#2E6F40]' : 'text-[#9E2A2B]'
                    }`}
                  >
                    {formatINR(pnl.netProfit)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. BALANCE SHEET */}
      {subTab === 'balance_sheet' && (
        <section aria-label="Balance Sheet" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden">
          <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
                Balance Sheet (As at {effectiveTo ?? 'Present'})
              </h2>
              <p className="text-xs text-[#6E5649] mt-0.5">
                Double-entry position proving Total Assets = Total Liabilities + Capital &amp; Retained Earnings
              </p>
            </div>
            <div className="text-xs font-semibold">
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  balanceSheet.isBalanced
                    ? 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]'
                    : 'bg-[#FBEAEA] text-[#9E2A2B] border-[#F0C8C8]'
                }`}
              >
                {balanceSheet.isBalanced
                  ? 'Balanced · Assets = Liabilities + Equity'
                  : 'Imbalance detected'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E4D5C3]">
            {/* Liabilities & Equity */}
            <div className="p-5 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#8E352E]">
                Liabilities, Capital &amp; Retained Earnings
              </h3>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#2C1A15]">Capital &amp; Profit Reserves</p>
                {balanceSheet.capitalAndEarnings.map((c) => (
                  <div key={c.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                    <span className="text-[#6E5649]">{c.name}</span>
                    <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                      {formatINR(c.amount)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-3 border-t border-[#E4D5C3]">
                <p className="text-xs font-semibold text-[#2C1A15]">Current &amp; Member Liabilities</p>
                {balanceSheet.liabilities.length === 0 ? (
                  <p className="text-xs text-[#6E5649]">No outstanding liabilities.</p>
                ) : (
                  balanceSheet.liabilities.map((l) => (
                    <div key={l.name} className="flex items-center justify-between text-xs py-1 border-b border-[#E4D5C3]/60">
                      <div>
                        <span className="text-[#2C1A15] block">{l.name}</span>
                        <span className="text-[11px] text-[#6E5649]">{l.subGroup}</span>
                      </div>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(l.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-3 border-t border-[#E4D5C3] flex items-center justify-between text-sm font-bold">
                <span className="text-[#2C1A15]">Total Liabilities &amp; Capital</span>
                <span className="font-mono tabular-nums text-[#2C1A15]">
                  {formatINR(balanceSheet.totalLiabilitiesAndEquity)}
                </span>
              </div>
            </div>

            {/* Assets */}
            <div className="p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#8E352E]">
                  Assets (Cash, Bank &amp; Receivables)
                </h3>
                {balanceSheet.assets.length === 0 ? (
                  <p className="text-xs text-[#6E5649]">No asset balances recorded yet.</p>
                ) : (
                  balanceSheet.assets.map((a) => (
                    <div key={a.name} className="flex items-center justify-between text-xs py-1.5 border-b border-[#E4D5C3]/60">
                      <div>
                        <span className="text-[#2C1A15] block">{a.name}</span>
                        <span className="text-[11px] text-[#6E5649]">{a.subGroup}</span>
                      </div>
                      <span className="font-mono tabular-nums font-medium text-[#2C1A15]">
                        {formatINR(a.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-3 border-t border-[#E4D5C3] flex items-center justify-between text-sm font-bold">
                <span className="text-[#2C1A15]">Total Assets</span>
                <span className="font-mono tabular-nums text-[#2E6F40]">
                  {formatINR(balanceSheet.totalAssets)}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. TRIAL BALANCE */}
      {subTab === 'trial_balance' && (
        <section aria-label="Trial Balance" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden">
          <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#8E352E]">
                Trial Balance
              </h2>
              <p className="text-xs text-[#6E5649] mt-0.5">
                Opening, period movement, and closing Dr/Cr balances across all Chart of Accounts heads
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                trialBalance.isBalanced
                  ? 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]'
                  : 'bg-[#FBEAEA] text-[#9E2A2B] border-[#F0C8C8]'
              }`}
            >
              {trialBalance.isBalanced
                ? `Balanced · Total Dr = Total Cr (${formatINR(trialBalance.totalClosingDebit)})`
                : 'Out of balance'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Ledger Account</th>
                  <th className="py-3 px-4">Group</th>
                  <th className="py-3 px-4 text-right">Opening Dr</th>
                  <th className="py-3 px-4 text-right">Opening Cr</th>
                  <th className="py-3 px-4 text-right">Period Dr</th>
                  <th className="py-3 px-4 text-right">Period Cr</th>
                  <th className="py-3 px-4 text-right">Closing Dr</th>
                  <th className="py-3 px-4 text-right">Closing Cr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-4 text-center text-[#6E5649]">
                      No ledger balances recorded yet. Post a voucher or set opening balance to populate Trial Balance.
                    </td>
                  </tr>
                ) : (
                  trialBalance.rows.map((r) => (
                    <tr key={r.coaId} className="hover:bg-[#F5ECE0]/45">
                      <td className="py-2.5 px-4 font-mono text-[#6E5649]">{r.code}</td>
                      <td className="py-2.5 px-4 font-semibold text-[#2C1A15]">{r.name}</td>
                      <td className="py-2.5 px-4 text-[#6E5649]">{r.group}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6E5649]">
                        {r.openingDebit > 0 ? formatINR(r.openingDebit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#6E5649]">
                        {r.openingCredit > 0 ? formatINR(r.openingCredit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2C1A15]">
                        {r.periodDebit > 0 ? formatINR(r.periodDebit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2C1A15]">
                        {r.periodCredit > 0 ? formatINR(r.periodCredit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#2C1A15]">
                        {r.closingDebit > 0 ? `${formatINR(r.closingDebit)} Dr` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#2C1A15]">
                        {r.closingCredit > 0 ? `${formatINR(r.closingCredit)} Cr` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {trialBalance.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-[#E4D5C3] bg-[#F5ECE0]/75 text-xs font-bold text-[#2C1A15]">
                    <td colSpan={3} className="py-3 px-4">TOTAL</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(trialBalance.totalOpeningDebit)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(trialBalance.totalOpeningCredit)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(trialBalance.totalPeriodDebit)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(trialBalance.totalPeriodCredit)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2E6F40]">{formatINR(trialBalance.totalClosingDebit)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2E6F40]">{formatINR(trialBalance.totalClosingCredit)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}

      {/* 4. DAY BOOK, BANK/UPI BOOK & CASH BOOK */}
      {subTab === 'books' && (
        <section aria-label="Accounting Books" className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas overflow-hidden">
          <div className="p-5 border-b border-[#E4D5C3] flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5ECE0] border border-[#E4D5C3]">
              {(
                [
                  { id: 'day_book', label: `Day Book (${dayBookRows.length})` },
                  { id: 'bank_book', label: `Bank / UPI Book (${formatINR(bankBook.closingBookBalance)})` },
                  { id: 'cash_book', label: `Cash Book (${formatINR(cashBook.closingBookBalance)})` },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBookTab(b.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    bookTab === b.id
                      ? 'bg-[#C45D28] text-[#FFFDF9]'
                      : 'text-[#6E5649] hover:text-[#2C1A15]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {bookTab !== 'day_book' && (
              <div className="text-xs text-[#6E5649]">
                Opening: <strong className="font-mono tabular-nums text-[#2C1A15]">{formatINR(bookTab === 'bank_book' ? bankBook.openingBookBalance : cashBook.openingBookBalance)}</strong> · Closing:{' '}
                <strong className="font-mono tabular-nums text-[#2E6F40]">
                  {formatINR(bookTab === 'bank_book' ? bankBook.closingBookBalance : cashBook.closingBookBalance)}
                </strong>
              </div>
            )}
          </div>

          {bookTab === 'day_book' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Voucher #</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Particulars &amp; Narration</th>
                    <th className="py-3 px-4">Double-Entry (Dr / Cr)</th>
                    <th className="py-3 px-4 text-right">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
                  {dayBookRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-[#6E5649]">
                        No vouchers found in the selected period.
                      </td>
                    </tr>
                  ) : (
                    dayBookRows.map((tx) => {
                      const lines = deriveVoucherLines(tx, accounts);
                      return (
                        <tr key={tx.id} className="hover:bg-[#F5ECE0]/45 align-top">
                          <td className="py-3 px-4 font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                            {tx.date}
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold text-[#2C1A15] whitespace-nowrap">
                            {tx.voucherNumber ?? tx.id}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#8E352E] whitespace-nowrap">
                            {inferVoucherType(tx)}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-semibold text-[#2C1A15] block">{tx.payee}</span>
                            <span className="text-[#6E5649]">{tx.description}</span>
                            {tx.invoiceNumber && (
                              <span className="block text-[11px] text-[#6E5649]">
                                Inv: {tx.invoiceNumber}
                                {tx.partyGstin ? ` · GSTIN ${tx.partyGstin}` : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 space-y-0.5">
                            {lines.map((l, idx) => (
                              <div key={`${tx.id}-l-${idx}`} className="flex items-center justify-between gap-4 text-[11px]">
                                <span className={l.debit > 0 ? 'text-[#2C1A15] font-medium' : 'text-[#6E5649] pl-3'}>
                                  {l.debit > 0 ? 'Dr' : 'Cr'} {l.coaName}
                                </span>
                                <span className="font-mono tabular-nums text-[#2C1A15]">
                                  {formatINR(l.debit > 0 ? l.debit : l.credit)}
                                </span>
                              </div>
                            ))}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#2C1A15] whitespace-nowrap">
                            {formatINR(tx.amount)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4D5C3] bg-[#F5ECE0]/75 text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Voucher #</th>
                    <th className="py-3 px-4">Counter Account &amp; Particulars</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4 text-right">Receipt (Dr)</th>
                    <th className="py-3 px-4 text-right">Payment (Cr)</th>
                    <th className="py-3 px-4 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4D5C3]/60 text-xs">
                  {(bookTab === 'bank_book' ? bankBook.rows : cashBook.rows).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 px-4 text-center text-[#6E5649]">
                        No {bookTab === 'bank_book' ? 'Bank / UPI / NetBanking' : 'Cash'} movements recorded in this period.
                      </td>
                    </tr>
                  ) : (
                    (bookTab === 'bank_book' ? bankBook.rows : cashBook.rows).map((r) => (
                      <tr key={r.id} className="hover:bg-[#F5ECE0]/45">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#6E5649] whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#2C1A15] whitespace-nowrap">
                          {r.voucherNumber}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="font-medium text-[#2C1A15] block">{r.counterAccount}</span>
                          <span className="text-[#6E5649]">{r.particulars}</span>
                        </td>
                        <td className="py-2.5 px-4 text-[#6E5649] whitespace-nowrap">{r.mode}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2E6F40] font-semibold">
                          {r.debit > 0 ? formatINR(r.debit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#9E2A2B] font-semibold">
                          {r.credit > 0 ? formatINR(r.credit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#2C1A15]">
                          {formatINR(r.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
