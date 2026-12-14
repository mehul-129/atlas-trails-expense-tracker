import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Landmark, TrendingUp, Wallet } from 'lucide-react';
import { formatINR } from '../lib/finance.ts';
import type {
  AccountHolder,
  AccountLedgerSummary,
  CompanyCashSummary,
  LedgerEntryType,
  PeriodMetrics,
} from '../lib/types.ts';

interface ExecutiveSummaryViewProps {
  cashSummary: CompanyCashSummary;
  monthMetrics: PeriodMetrics;
  quarterMetrics: PeriodMetrics;
  accountSummaries: AccountLedgerSummary[];
  currentUser: AccountHolder;
  onNavigateLedgers: (accountId?: string) => void;
  onNavigatePaymentModes: () => void;
  onOpenSettle: (params: {
    accountId: string;
    type: LedgerEntryType;
    amount: string;
    payee: string;
    description: string;
    isAdjustmentMode: boolean;
  }) => void;
  onQuickLogEntry: () => void;
}

export function ExecutiveSummaryView({
  cashSummary,
  monthMetrics,
  quarterMetrics,
  accountSummaries,
  currentUser,
  onNavigateLedgers,
  onNavigatePaymentModes,
  onOpenSettle,
  onQuickLogEntry,
}: ExecutiveSummaryViewProps) {
  const [period, setPeriod] = useState<'month' | 'quarter'>('month');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const isAdmin = currentUser.role === 'admin';
  const activeMetrics = period === 'month' ? monthMetrics : quarterMetrics;

  const myPocketSummary = useMemo(
    () =>
      accountSummaries.find((s) => s.account.id === currentUser.id) ??
      accountSummaries[0],
    [accountSummaries, currentUser.id],
  );

  const maxSeriesVal = useMemo(() => {
    let max = 0;
    for (const pt of activeMetrics.series) {
      if (pt.revenue > max) max = pt.revenue;
      if (pt.cost > max) max = pt.cost;
    }
    return max > 0 ? max : 100000;
  }, [activeMetrics]);

  // SVG chart geometry for Revenue vs Cost bars + Net Profit trend line
  const chartWidth = 640;
  const chartHeight = 230;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 38;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;

  const count = Math.max(activeMetrics.series.length, 1);
  const groupW = innerW / count;
  const barW = Math.min(34, groupW * 0.28);

  const profitLinePoints = activeMetrics.series
    .map((pt, i) => {
      const cx = padLeft + i * groupW + groupW / 2;
      const clampedProfit = Math.max(0, pt.profit);
      const y = padTop + innerH - (clampedProfit / maxSeriesVal) * innerH;
      return `${cx},${y}`;
    })
    .join(' ');

  const hoveredPoint = hoveredIdx !== null ? activeMetrics.series[hoveredIdx] : null;
  const hoverPercentX =
    hoveredIdx !== null ? ((hoveredIdx + 0.5) / Math.max(activeMetrics.series.length, 1)) * 100 : 50;

  function triggerSettle(summary: AccountLedgerSummary) {
    const isMemberOwesCo = summary.status === 'owes_company';
    onOpenSettle({
      accountId: summary.account.id,
      type: isMemberOwesCo ? 'given' : 'taken',
      amount: String(summary.netAmount),
      payee: isMemberOwesCo
        ? 'Atlas Trails Company Account'
        : `${summary.account.name} Settlement`,
      description: isMemberOwesCo
        ? `Settlement received from ${summary.account.name}`
        : `Reimbursement paid to ${summary.account.name}`,
      isAdjustmentMode: true,
    });
  }

  return (
    <div className="space-y-6">
      {/* Top Hero Row: Company Cash Available + Net Profit/Cost + My Pocket */}
      <section
        aria-label="Company cash position and personal pocket glance"
        className="grid grid-cols-1 lg:grid-cols-12 gap-4"
      >
        {/* Hero 1: Company Cash Available */}
        <div className="lg:col-span-5 bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E352E] block">
                Company Cash Position
              </span>
              <h2 className="font-serif text-lg font-semibold text-[#2C1A15] mt-0.5">
                Available in Company Account
              </h2>
            </div>
            <span className="w-9 h-9 rounded-xl bg-[#8E352E]/10 text-[#8E352E] flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          <div className="space-y-2">
            <span
              className={`font-mono tabular-nums text-3xl sm:text-4xl font-bold block ${
                cashSummary.totalMoneyAvailableInCompany >= 0 ? 'text-[#2E6F40]' : 'text-[#9E2A2B]'
              }`}
            >
              {formatINR(cashSummary.totalMoneyAvailableInCompany)}
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E5649]">
              <span>
                Bank / UPI:{' '}
                <strong className="font-mono tabular-nums text-[#2C1A15]">
                  {formatINR(cashSummary.bankBookBalance ?? 0)}
                </strong>
              </span>
              <span>
                Cash-in-Hand:{' '}
                <strong className="font-mono tabular-nums text-[#2C1A15]">
                  {formatINR(cashSummary.cashInHandBalance ?? 0)}
                </strong>
              </span>
              <span>
                Opening:{' '}
                <strong className="font-mono tabular-nums text-[#2C1A15]">
                  {formatINR(cashSummary.openingBalance)}
                </strong>
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4D5C3]/80 flex items-center justify-between text-xs">
            <span className="text-[#6E5649]">
              Total Inflow:{' '}
              <strong className="font-mono tabular-nums text-[#2C1A15]">
                {formatINR(cashSummary.totalRevenueInflow)}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigateLedgers()}
              className="font-semibold text-[#C45D28] hover:text-[#A84B1D] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Statements</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Hero 2: Profit & Cost Summary Card */}
        <div className="lg:col-span-4 bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E352E] block">
                Operations &amp; Outflow
              </span>
              <h2 className="font-serif text-lg font-semibold text-[#2C1A15] mt-0.5">
                Expenses &amp; Net Margin
              </h2>
            </div>
            <span className="w-9 h-9 rounded-xl bg-[#C45D28]/12 text-[#C45D28] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <span className="text-[11px] text-[#6E5649] block">Total Expenses Incurred</span>
              <span className="font-mono tabular-nums text-2xl font-bold text-[#9E2A2B] mt-0.5 block">
                {formatINR(cashSummary.totalExpensesIncurred)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E4D5C3]/70 text-xs">
              <div>
                <span className="text-[11px] text-[#6E5649] block">Member Receivables</span>
                <span className="font-mono tabular-nums font-bold text-[#B4690E]">
                  {formatINR(cashSummary.totalReceivableFromMembers)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#6E5649] block">Member Payables</span>
                <span className="font-mono tabular-nums font-bold text-[#2E6F40]">
                  {formatINR(cashSummary.totalPayableToMembers)}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4D5C3]/80 flex items-center justify-between text-xs">
            <span className="text-[#6E5649]">UPI · NetBanking · Cash</span>
            <button
              type="button"
              onClick={onNavigatePaymentModes}
              className="font-semibold text-[#C45D28] hover:text-[#A84B1D] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Inspect Modes</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Hero 3: My Pocket Quick-Glance Card */}
        <div className="lg:col-span-3 bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#8E352E] text-[#FFFDF9] font-serif text-base font-semibold flex items-center justify-center shrink-0">
              {currentUser.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E352E] block">
                My Pocket
              </span>
              <h2 className="font-serif text-base font-semibold text-[#2C1A15] truncate">
                {currentUser.name}
              </h2>
            </div>
          </div>

          {myPocketSummary ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6E5649]">Taken from Co.</span>
                <span className="font-mono tabular-nums font-semibold text-[#2C1A15]">
                  {formatINR(myPocketSummary.moneyTakenFromCompany)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6E5649]">Spent / Given</span>
                <span className="font-mono tabular-nums font-semibold text-[#2C1A15]">
                  {formatINR(myPocketSummary.moneyGivenOrSpentForCompany)}
                </span>
              </div>
              <div
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                  myPocketSummary.status === 'owes_company'
                    ? 'bg-[#FBEAEA] text-[#9E2A2B] border border-[#F0C8C8]'
                    : myPocketSummary.status === 'receivable_from_company'
                      ? 'bg-[#EAF4EC] text-[#2E6F40] border border-[#C8E2CE]'
                      : 'bg-[#F5ECE0] text-[#6E5649] border border-[#E4D5C3]'
                }`}
              >
                <span className="truncate">{myPocketSummary.statusLabel}</span>
                <span className="font-mono tabular-nums font-bold shrink-0">
                  {formatINR(myPocketSummary.netAmount)}
                </span>
              </div>
            </div>
          ) : null}

          <div className="pt-2 flex items-center gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={onQuickLogEntry}
                className="w-full h-9 px-3 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] text-xs font-semibold text-[#FFFDF9] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Log My Expense</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateLedgers(currentUser.id === 'guest' ? undefined : currentUser.id)}
                className="w-full h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/60 hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] cursor-pointer"
              >
                View My Statement
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4-Member Horizontal Card Strip with Progress Bars & 1-Click Settle */}
      <section aria-label="Company account holders ledger strip" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#2C1A15]">
              Member Lena-Dena Balances
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Compare Taken vs. Spent across company account holders or settle balances in one click.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateLedgers()}
            className="text-xs font-semibold text-[#C45D28] hover:text-[#A84B1D] inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Open Full Statements</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {accountSummaries.map((s, idx) => {
            const totalFlow = s.moneyTakenFromCompany + s.moneyGivenOrSpentForCompany;
            const spentPct =
              totalFlow > 0
                ? Math.min(100, Math.round((s.moneyGivenOrSpentForCompany / totalFlow) * 100))
                : 50;
            const takenPct = totalFlow > 0 ? 100 - spentPct : 50;

            const pillClasses =
              s.status === 'owes_company'
                ? 'bg-[#FBEAEA] text-[#9E2A2B] border-[#F0C8C8]'
                : s.status === 'receivable_from_company'
                  ? 'bg-[#EAF4EC] text-[#2E6F40] border-[#C8E2CE]'
                  : 'bg-[#F5ECE0] text-[#6E5649] border-[#E4D5C3]';

            const avatarBg = idx % 2 === 0 ? 'bg-[#C45D28]' : 'bg-[#8E352E]';

            return (
              <div
                key={s.account.id}
                className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 flex flex-col justify-between gap-4 hover:border-[#C45D28]/50 transition-colors"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigateLedgers(s.account.id)}
                      className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0"
                    >
                      <span
                        className={`w-9 h-9 rounded-full ${avatarBg} text-[#FFFDF9] font-serif text-sm font-semibold flex items-center justify-center shrink-0`}
                      >
                        {s.account.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <span className="font-serif font-semibold text-base text-[#2C1A15] group-hover:text-[#C45D28] block truncate">
                          {s.account.name}
                        </span>
                        <span className="text-[11px] text-[#6E5649] block truncate">
                          {s.transactionCount} {s.transactionCount === 1 ? 'entry' : 'entries'}
                        </span>
                      </div>
                    </button>

                    {isAdmin && s.netAmount > 0.01 && (
                      <button
                        type="button"
                        onClick={() => triggerSettle(s)}
                        className="h-8 px-2.5 rounded-lg bg-[#C45D28]/12 hover:bg-[#C45D28] text-[#C45D28] hover:text-[#FFFDF9] text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Settle
                      </button>
                    )}
                  </div>

                  {/* Taken vs Spent Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6E5649]">
                        Taken{' '}
                        <strong className="font-mono tabular-nums text-[#2C1A15]">
                          {formatINR(s.moneyTakenFromCompany)}
                        </strong>
                      </span>
                      <span className="text-[#6E5649]">
                        Spent{' '}
                        <strong className="font-mono tabular-nums text-[#2C1A15]">
                          {formatINR(s.moneyGivenOrSpentForCompany)}
                        </strong>
                      </span>
                    </div>
                    <div
                      className="h-2 w-full rounded-full bg-[#F5ECE0] overflow-hidden flex"
                      aria-label={`Taken ${takenPct}% vs Spent ${spentPct}%`}
                    >
                      <div
                        className="h-full bg-[#D98A4E] transition-all"
                        style={{ width: `${takenPct}%` }}
                      />
                      <div
                        className="h-full bg-[#2E6F40] transition-all"
                        style={{ width: `${spentPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bold Semantic Status Badge */}
                <button
                  type="button"
                  onClick={() => onNavigateLedgers(s.account.id)}
                  className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer ${pillClasses}`}
                >
                  <span className="text-[11px] font-semibold flex items-center gap-1 truncate">
                    {s.status === 'settled' && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{s.statusLabel}</span>
                  </span>
                  <span className="font-mono tabular-nums text-sm font-bold shrink-0">
                    {formatINR(s.netAmount)}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Monthly & Quarterly Profit & Cost Summary Chart */}
      <section
        aria-label="Profit and cost summary"
        className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#2C1A15]">
              Profit &amp; Cost Summary
            </h2>
            <p className="text-xs text-[#6E5649] mt-0.5">
              Hover any period bar to inspect Revenue, Expenses, and Net Profit
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Period selector"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5ECE0] border border-[#E4D5C3]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'month'}
              onClick={() => {
                setPeriod('month');
                setHoveredIdx(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                period === 'month'
                  ? 'bg-[#8E352E] text-[#FFFDF9] shadow-xs'
                  : 'text-[#6E5649] hover:text-[#2C1A15]'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'quarter'}
              onClick={() => {
                setPeriod('quarter');
                setHoveredIdx(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                period === 'quarter'
                  ? 'bg-[#8E352E] text-[#FFFDF9] shadow-xs'
                  : 'text-[#6E5649] hover:text-[#2C1A15]'
              }`}
            >
              This Quarter
            </button>
          </div>
        </div>

        {/* Period KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-[#E4D5C3]/80 py-4">
          <div>
            <span className="text-xs text-[#6E5649] block">Total Revenue / Inflow</span>
            <span className="font-mono tabular-nums text-xl font-bold text-[#C45D28] mt-0.5 block">
              {formatINR(activeMetrics.totalRevenue)}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#6E5649] block">Total Cost / Expenses</span>
            <span className="font-mono tabular-nums text-xl font-bold text-[#8E352E] mt-0.5 block">
              {formatINR(activeMetrics.totalCost)}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#6E5649] block">Net Profit</span>
            <span
              className={`font-mono tabular-nums text-xl font-bold mt-0.5 block ${
                activeMetrics.netProfit >= 0 ? 'text-[#2E6F40]' : 'text-[#9E2A2B]'
              }`}
            >
              {formatINR(activeMetrics.netProfit)}
            </span>
          </div>
        </div>

        {/* Bar + Profit Line SVG Visualization with Custom Cream Hover Tooltip */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-end gap-5 text-xs text-[#6E5649]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#C45D28] inline-block" aria-hidden="true" />
              Revenue / Inflow
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#8E352E] inline-block" aria-hidden="true" />
              Cost / Expenses
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#4A6B5D] inline-block" aria-hidden="true" />
              Net Profit Trend
            </span>
          </div>

          <div className="relative w-full overflow-x-auto">
            {hoveredPoint && (
              <div
                className="hidden sm:block pointer-events-none absolute top-1 z-10 -translate-x-1/2 bg-[#FFFDF9] border border-[#E4D5C3] rounded-xl shadow-atlas px-3.5 py-2 text-xs whitespace-nowrap"
                style={{ left: `${Math.min(82, Math.max(18, hoverPercentX))}%` }}
              >
                <span className="font-serif font-semibold text-[#2C1A15] block mb-1">
                  {hoveredPoint.label}
                </span>
                <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
                  <span className="text-[#C45D28]">Rev {formatINR(hoveredPoint.revenue)}</span>
                  <span className="text-[#8E352E]">Cost {formatINR(hoveredPoint.cost)}</span>
                  <span className={hoveredPoint.profit >= 0 ? 'text-[#2E6F40] font-bold' : 'text-[#9E2A2B] font-bold'}>
                    Net {formatINR(hoveredPoint.profit)}
                  </span>
                </div>
              </div>
            )}

            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full min-w-[460px] h-56"
              role="img"
              aria-label={`Profit and cost comparison chart for ${period === 'month' ? 'this month' : 'this quarter'}`}
            >
              {/* Horizontal baseline grid */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padTop + innerH - frac * innerH;
                return (
                  <line
                    key={frac}
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    stroke="#E4D5C3"
                    strokeWidth="1"
                    strokeDasharray={frac > 0 ? '3 3' : undefined}
                  />
                );
              })}

              {/* Bars per period bucket */}
              {activeMetrics.series.map((pt, i) => {
                const groupX = padLeft + i * groupW;
                const centerX = groupX + groupW / 2;
                const revH = (pt.revenue / maxSeriesVal) * innerH;
                const costH = (pt.cost / maxSeriesVal) * innerH;
                const isHovered = hoveredIdx === i;

                return (
                  <g
                    key={pt.label}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <rect
                      x={groupX + 4}
                      y={padTop}
                      width={groupW - 8}
                      height={innerH}
                      fill={isHovered ? '#F5ECE0' : 'transparent'}
                      opacity={isHovered ? 0.7 : 1}
                      rx="8"
                    />
                    {/* Revenue bar - Terracotta */}
                    <rect
                      x={centerX - barW - 3}
                      y={padTop + innerH - revH}
                      width={barW}
                      height={Math.max(revH, 2)}
                      fill="#C45D28"
                      rx="4"
                    />
                    {/* Cost bar - Deep Rust */}
                    <rect
                      x={centerX + 3}
                      y={padTop + innerH - costH}
                      width={barW}
                      height={Math.max(costH, 2)}
                      fill="#8E352E"
                      rx="4"
                    />
                    <text
                      x={centerX}
                      y={chartHeight - 12}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#6E5649"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}

              {/* Profit trend line - Muted Sage */}
              {activeMetrics.series.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#4A6B5D"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={profitLinePoints}
                />
              )}
              {activeMetrics.series.map((pt, i) => {
                const cx = padLeft + i * groupW + groupW / 2;
                const clampedProfit = Math.max(0, pt.profit);
                const cy = padTop + innerH - (clampedProfit / maxSeriesVal) * innerH;
                return (
                  <circle
                    key={`${pt.label}-dot`}
                    cx={cx}
                    cy={cy}
                    r="4.5"
                    fill="#4A6B5D"
                    stroke="#FFFDF9"
                    strokeWidth="2"
                  />
                );
              })}
            </svg>
          </div>
        </div>
      </section>
    </div>
  );
}
